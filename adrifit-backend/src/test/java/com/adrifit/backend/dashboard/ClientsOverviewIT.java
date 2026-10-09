package com.adrifit.backend.dashboard;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** GET /api/clients/overview: one row per client for the trainer's client list (mockup 20). */
class ClientsOverviewIT extends AbstractIntegrationTest {

    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");
    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void everyClient_withPlanPaymentsTrainingRoutineReviewAdherenceAndRisk() {
        String trainer = trainerToken();
        LocalDate today = LocalDate.now(MADRID);
        Long workout4 = workout(trainer, "Torso pierna", 4, null);

        // Ana: routine of 4 days, last session 12 days ago -> red; 3 sessions in the last 4 weeks.
        Long ana = client(trainer, "ana", "Ana", 30);
        assign(trainer, ana, workout4, 30);
        logs(ana, today.minusDays(12), today.minusDays(14), today.minusDays(20));

        // Laura: started 21 days ago (weekly), check-ins in the 1st and 2nd week, trains as planned.
        Long laura = client(trainer, "laura", "Laura", 21);
        assign(trainer, laura, workout(trainer, "Full body", 2, null), 21);
        logs(laura, today.minusDays(1), today.minusDays(4), today.minusDays(8), today.minusDays(11));
        String lauraToken = login("laura", "secret123");
        submitReport(lauraToken, 66.0, null, 4);
        submitReport(lauraToken, 65.5, null, 4);
        List<Long> reports = jdbc.queryForList("SELECT id FROM weekly_reports WHERE client_id = ? ORDER BY id", Long.class, laura);
        jdbc.update("UPDATE weekly_reports SET created_at = ? WHERE id = ?", at(today.minusDays(20)), reports.get(0));
        jdbc.update("UPDATE weekly_reports SET created_at = ? WHERE id = ?", at(today.minusDays(13)), reports.get(1));

        // Eva: a payment 5 days overdue -> amber; no routine ever.
        Long eva = client(trainer, "eva", "Eva", 10);
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ?", today.minusDays(5), eva);

        // Carlos: a 2-week routine assigned 20 days ago (ended 6 days ago); a routine before it ended 30 days ago.
        Long carlos = client(trainer, "carlos", "Carlos", 40);
        assign(trainer, carlos, workout(trainer, "Bloque corto", 3, 2), 20);
        jdbc.update("INSERT INTO client_workouts (client_id, workout_id, assigned_at, end_date, active) VALUES (?, ?, ?, ?, FALSE)",
                carlos, workout4, at(today.minusDays(60)), today.minusDays(30));

        // Dani: his routine was taken away 3 days ago.
        Long dani = client(trainer, "dani", "Dani", 5);
        assign(trainer, dani, workout4, 5);
        jdbc.update("UPDATE client_workouts SET active = FALSE, end_date = ? WHERE client_id = ?", today.minusDays(3), dani);

        // Javier: accepted request, activation link not used yet. Marta: temporary password never changed.
        // Pablo: the trainer reset his password, but he already sent a check-in (account in use).
        Long javier = client(trainer, "javier", "Javier", 1);
        jdbc.update("UPDATE users SET activation_token_hash = 'x' WHERE id = (SELECT user_id FROM clients WHERE id = ?)", javier);
        Long marta = client(trainer, "marta", "Marta", 1);
        Long pablo = client(trainer, "pablo", "Pablo", 8);
        submitReport(login("pablo", "secret123"), 80.0, null, 4);
        jdbc.update("UPDATE users SET must_change_password = TRUE WHERE id IN (SELECT user_id FROM clients WHERE id IN (?, ?))", marta, pablo);

        // Sara: paused subscription, not assessed for risk.
        Long sara = client(trainer, "sara", "Sara", 60);
        jdbc.update("UPDATE subscriptions SET status = 'PAUSED' WHERE client_id = ?", sara);

        var response = getList("/api/clients/overview", trainer);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> rows = response.getBody();
        assertThat(rows).hasSize(9);

        Map<String, Object> a = row(rows, ana);
        assertThat(a).containsEntry("subscriptionStatus", "ACTIVE").containsEntry("planName", "Premium")
                .containsEntry("billingPeriod", "MONTHLY").containsEntry("messagingEnabled", true)
                .containsEntry("accountActivated", true).containsEntry("lastTrainedOn", today.minusDays(12).toString())
                .containsEntry("routineName", "Torso pierna").containsEntry("routineDaysPerWeek", 4)
                .containsEntry("withoutRoutine", false).containsEntry("overdueSince", null)
                .containsEntry("reviewFrequencyDays", 7).containsEntry("reportCount", 0);
        assertThat(((Number) a.get("price")).doubleValue())
                .isEqualTo(jdbc.queryForObject("SELECT amount FROM payments WHERE client_id = ?", Number.class, ana).doubleValue());
        assertThat(a.get("weeklyTraining")).isEqualTo(List.of(0, 2, 1, 0));
        assertThat(risk(a)).containsEntry("level", "HIGH").containsEntry("daysWithoutTraining", 12);
        assertThat(a.get("nextReviewDate")).isNotNull();
        // Started 30 days ago, never sent one: 0 of the 4 periods already due.
        assertThat(a).containsEntry("adherencePct", 0).containsEntry("adherenceDone", 0).containsEntry("adherenceTotal", 4);

        Map<String, Object> l = row(rows, laura);
        assertThat(l).containsEntry("risk", null).containsEntry("reportCount", 2).containsEntry("withoutRoutine", false)
                .containsEntry("routineEndsOn", null);
        // Periods 0-2 due (the current 4th one isn't sent yet): 2 of 3.
        assertThat(l).containsEntry("adherencePct", 67).containsEntry("adherenceDone", 2).containsEntry("adherenceTotal", 3);
        assertThat(l.get("weeklyTraining")).isEqualTo(List.of(0, 0, 2, 2));

        Map<String, Object> e = row(rows, eva);
        assertThat(e).containsEntry("overdueSince", today.minusDays(5).toString())
                .containsEntry("withoutRoutine", true).containsEntry("withoutRoutineSince", null).containsEntry("routineName", null);
        assertThat(risk(e)).containsEntry("level", "MEDIUM").containsEntry("overduePayment", true);

        Map<String, Object> c = row(rows, carlos);
        assertThat(c).containsEntry("routineName", "Bloque corto").containsEntry("routineEndsOn", today.minusDays(7).toString())
                .containsEntry("withoutRoutine", true).containsEntry("withoutRoutineSince", today.minusDays(6).toString());

        assertThat(row(rows, dani)).containsEntry("withoutRoutine", true).containsEntry("routineName", null)
                .containsEntry("withoutRoutineSince", today.minusDays(3).toString());

        assertThat(row(rows, javier)).containsEntry("accountActivated", false);
        assertThat(row(rows, marta)).containsEntry("accountActivated", false);
        assertThat(row(rows, pablo)).containsEntry("accountActivated", true);

        assertThat(row(rows, sara)).containsEntry("subscriptionStatus", "PAUSED").containsEntry("risk", null)
                .containsEntry("nextReviewDate", null).containsEntry("planName", "Premium");
    }

    @Test
    void clientWithoutSubscription_hasNoPlanNorReview() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", "Ana", 3);
        jdbc.update("DELETE FROM payments WHERE client_id = ?", ana);
        jdbc.update("DELETE FROM subscriptions WHERE client_id = ?", ana);

        Map<String, Object> a = row(getList("/api/clients/overview", trainer).getBody(), ana);
        assertThat(a).containsEntry("subscriptionStatus", null).containsEntry("planName", null).containsEntry("price", null)
                .containsEntry("messagingEnabled", false).containsEntry("risk", null).containsEntry("nextReviewDate", null);
        assertThat(a.get("weeklyTraining")).isEqualTo(List.of(0, 0, 0, 0));
    }

    @Test
    void onlyTheTrainer_andOnlyHisSpace() {
        String real = trainerToken();
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                    + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)", TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long realClient = client(real, "real1", "Real", 20);
        Long testClient = client(test, "prueba1", "Prueba", 20);
        jdbc.update("UPDATE payments SET due_date = ?", LocalDate.now(MADRID).minusDays(3));
        logs(realClient, LocalDate.now(MADRID).minusDays(1));
        logs(testClient, LocalDate.now(MADRID).minusDays(2));

        List<Map<String, Object>> realRows = getList("/api/clients/overview", real).getBody();
        List<Map<String, Object>> testRows = getList("/api/clients/overview", test).getBody();
        assertThat(realRows).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(realClient);
        assertThat(testRows).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(testClient);
        assertThat(realRows.get(0)).containsEntry("lastTrainedOn", LocalDate.now(MADRID).minusDays(1).toString());
        assertThat(testRows.get(0)).containsEntry("lastTrainedOn", LocalDate.now(MADRID).minusDays(2).toString());
        assertThat(risk(realRows.get(0))).containsEntry("overduePayment", true);
        assertThat(risk(testRows.get(0))).containsEntry("overduePayment", true);

        assertThat(rest.exchange("/api/clients/overview", org.springframework.http.HttpMethod.GET,
                auth(login("real1", "secret123")), String.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(rest.exchange("/api/clients/overview", org.springframework.http.HttpMethod.GET, auth(null), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Premium client (weekly check-in) whose subscription started that many days ago. */
    private Long client(String trainer, String username, String firstName, int startedDaysAgo) {
        Long id = createClient(trainer, username, username + "@mail.com", "secret123");
        jdbc.update("UPDATE clients SET first_name = ? WHERE id = ?", firstName, id);
        jdbc.update("UPDATE subscriptions SET start_date = ? WHERE client_id = ?", LocalDate.now(MADRID).minusDays(startedDaysAgo), id);
        return id;
    }

    private Long workout(String trainer, String name, int daysPerWeek, Integer weeks) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("daysPerWeek", daysPerWeek);
        body.put("durationWeeks", weeks);
        body.put("exercises", List.of(Map.of("exerciseName", "Sentadilla", "sets", 3, "reps", 8, "orderIndex", 0, "dayNumber", 1)));
        var response = post("/api/workouts", body, trainer);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(response);
    }

    private void assign(String trainer, Long clientId, Long workoutId, int daysAgo) {
        assertThat(post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer)
                .getStatusCode().is2xxSuccessful()).isTrue();
        jdbc.update("UPDATE client_workouts SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                at(LocalDate.now(MADRID).minusDays(daysAgo)), clientId);
    }

    private void logs(Long clientId, LocalDate... days) {
        for (LocalDate day : days) {
            jdbc.update("INSERT INTO workout_logs (client_id, workout_name, day_number, performed_on, created_at) VALUES (?, 'Rutina', 1, ?, ?)",
                    clientId, day, Timestamp.from(Instant.now()));
        }
    }

    private static Timestamp at(LocalDate day) {
        return Timestamp.from(day.atTime(10, 0).atZone(MADRID).toInstant());
    }

    private static Map<String, Object> row(List<Map<String, Object>> rows, Long clientId) {
        return rows.stream().filter(r -> ((Number) r.get("clientId")).longValue() == clientId).findFirst().orElseThrow();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> risk(Map<String, Object> row) {
        assertThat(row.get("risk")).as("risk of %s", row.get("clientId")).isNotNull();
        return (Map<String, Object>) row.get("risk");
    }
}
