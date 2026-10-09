package com.adrifit.backend.jobs;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.common.config.ClockConfig;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

/**
 * "Última ejecución" of the daily job in Cobros (screen 31): each run is kept with the charges it
 * created, and each trainer only sees the scheduled runs and the ones launched from his own space.
 */
class DailyJobRunIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Autowired
    private DailyJobs dailyJobs;

    private static LocalDate today() {
        return LocalDate.now(ClockConfig.ZONE_ID);
    }

    /** The subscription of the client renews today: the next run creates one charge. */
    private void renewsToday(Long clientId) {
        LocalDate start = today().minusMonths(1);
        jdbc.update("UPDATE subscriptions SET start_date = ?, billing_anchor_date = ?, renewal_date = ? WHERE client_id = ?",
                start, start, today(), clientId);
        jdbc.update("UPDATE payments SET period_start = ?, period_end = ?, due_date = ? WHERE client_id = ?",
                start, today(), start, clientId);
    }

    private Map<String, Object> last(String token) {
        var response = get("/api/jobs/daily/last", token);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        return response.getBody();
    }

    @Test
    void beforeTheFirstRun_nothingYet() {
        Map<String, Object> last = last(trainerToken());
        assertThat(last.get("finishedAt")).isNull();
        assertThat(last.get("chargesCreated")).isNull();
        // The tests' schedule (Feb 30th) is not "every day at a fixed time".
        assertThat(last.get("scheduledTime")).isNull();
    }

    @Test
    void manualRun_isKeptWithTheChargesItCreated() {
        String trainer = trainerToken();
        renewsToday(createClient(trainer, "ana", "ana@mail.com", "ana12345"));
        createClient(trainer, "bob", "bob@mail.com", "bob12345");

        assertThat(post("/api/jobs/daily/run", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> last = last(trainer);
        assertThat(last).containsEntry("manual", true).containsEntry("chargesCreated", 1).containsEntry("errors", 0);
        assertThat(last.get("finishedAt")).isNotNull();
        assertThat(last.get("startedAt")).isNotNull();

        // A second run the same day creates nothing.
        post("/api/jobs/daily/run", Map.of(), trainer);
        assertThat(last(trainer)).containsEntry("chargesCreated", 0);
        assertThat(count("SELECT COUNT(*) FROM daily_job_runs")).isEqualTo(2);
        assertThat(get("/api/jobs/daily/last", login("ana", "ana12345")).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void eachSpaceSeesTheScheduledRunsAndItsOwnManualRuns() {
        String real = trainerToken();
        String test = testTrainerToken();
        renewsToday(createClient(real, "ana", "ana@mail.com", "ana12345"));
        renewsToday(createClient(test, "prueba1", "prueba1@mail.com", "secret123"));
        renewsToday(createClient(test, "prueba2", "prueba2@mail.com", "secret123"));

        // Launched from the real space: only renews the real client, and the test space doesn't see it.
        post("/api/jobs/daily/run", Map.of(), real);
        assertThat(last(real)).containsEntry("manual", true).containsEntry("chargesCreated", 1);
        assertThat(last(test).get("finishedAt")).isNull();

        // The scheduled run renews everyone; each space sees it with its own charges.
        dailyJobs.scheduledRun();
        assertThat(last(real)).containsEntry("manual", false).containsEntry("chargesCreated", 0);
        assertThat(last(test)).containsEntry("manual", false).containsEntry("chargesCreated", 2);
        assertThat(jdbc.queryForMap("SELECT sandbox, charges_created, test_charges_created FROM daily_job_runs "
                        + "WHERE manual = FALSE"))
                .containsEntry("sandbox", null).containsEntry("charges_created", 0).containsEntry("test_charges_created", 2);
    }

    @Test
    void scheduledTime_onlyForAFixedTimeEveryDay() {
        assertThat(DailyJobRuns.dailyTime("0 0 6 * * *")).isEqualTo("6:00");
        assertThat(DailyJobRuns.dailyTime(" 0 5 8 ? * * ")).isEqualTo("8:05");
        assertThat(DailyJobRuns.dailyTime("0 30 21 * * ?")).isEqualTo("21:30");
        assertThat(DailyJobRuns.dailyTime("0 0 6 * * MON-FRI")).isNull();
        assertThat(DailyJobRuns.dailyTime("0 */5 * * * *")).isNull();
        assertThat(DailyJobRuns.dailyTime("0 0 0 30 2 *")).isNull();
        assertThat(DailyJobRuns.dailyTime(null)).isNull();
    }

    private String testTrainerToken() {
        if (jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE username = ?", Integer.class, TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }
}
