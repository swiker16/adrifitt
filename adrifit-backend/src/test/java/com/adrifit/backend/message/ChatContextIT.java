package com.adrifit.backend.message;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Side panel of the trainer's chat: GET /api/messages/clients/{id}/context (spec 21). */
class ChatContextIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Autowired
    private Clock clock;

    private String trainer;
    private LocalDate today;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        today = LocalDate.now(clock);
    }

    @Test
    void context_bringsPlanLastWorkoutAdherenceReviewLatestCheckInRoutineAndNote() {
        Long clientId = createClient(trainer, "david", "david@mail.com", "david123");
        // Joined ten weeks ago: the adherence looks at the last 8 weeks.
        jdbc.update("UPDATE clients SET created_at = ?, notes = ? WHERE id = ?",
                Timestamp.from(today.minusWeeks(10).atStartOfDay(clock.getZone()).toInstant()),
                "Molestia antigua en rodilla derecha", clientId);

        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        report(clientId, monday.minusWeeks(5).plusDays(1), 82.0, "PENDING");
        report(clientId, monday.minusWeeks(5).plusDays(3), 81.6, "PENDING");   // same week: counts once
        report(clientId, monday.minusWeeks(3).plusDays(2), 81.0, "PENDING");
        report(clientId, monday.minusWeeks(1).plusDays(4), 80.4, "REVIEWED");
        report(clientId, monday.minusWeeks(9), 85.0, "PENDING");                // before the 8 weeks

        workoutLog(clientId, today.minusDays(3), 1, "Torso");
        workoutLog(clientId, today, 2, "Pierna");

        Long workoutId = id(post("/api/workouts", Map.of(
                "name", "Torso/Pierna", "daysPerWeek", 2,
                "exercises", List.of(Map.of("exerciseName", "Sentadilla", "sets", 4, "reps", 6,
                        "orderIndex", 0, "dayNumber", 1, "dayName", "Pierna"))), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);

        ResponseEntity<Map<String, Object>> response = get("/api/messages/clients/" + clientId + "/context", trainer);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> ctx = response.getBody();

        assertThat(ctx.get("planName")).isEqualTo("Premium");
        assertThat(ctx.get("billingPeriod")).isEqualTo("MONTHLY");
        assertThat(ctx.get("subscriptionStatus")).isEqualTo("ACTIVE");
        assertThat(((Number) ctx.get("price")).doubleValue()).isPositive();

        assertThat(ctx.get("lastWorkoutOn")).isEqualTo(today.toString());
        assertThat(ctx.get("lastWorkoutName")).isEqualTo("Pierna");

        // Weeks -7 … -1 (the current one has no check-in yet): 3 of 7 with a check-in.
        assertThat(ctx.get("adherenceWeeks")).isEqualTo(7);
        assertThat(ctx.get("reportedWeeks")).isEqualTo(3);
        assertThat(ctx.get("adherencePercent")).isEqualTo(43);

        int frequency = jdbc.queryForObject("SELECT review_frequency_days FROM plans WHERE name = 'Premium'", Integer.class);
        assertThat(ctx.get("nextReviewDate")).isEqualTo(today.plusDays(frequency).toString());
        assertThat(ctx.get("reviewState")).isNotNull();

        @SuppressWarnings("unchecked")
        Map<String, Object> last = (Map<String, Object>) ctx.get("lastReport");
        assertThat(((Number) last.get("weight")).doubleValue()).isEqualTo(80.4);
        assertThat(((Number) last.get("weightChange")).doubleValue()).isEqualTo(-0.6);
        assertThat(last.get("status")).isEqualTo("REVIEWED");
        assertThat(last.get("comments")).isEqualTo("Semana " + monday.minusWeeks(1).plusDays(4));

        assertThat(((Number) ctx.get("workoutId")).longValue()).isEqualTo(workoutId);
        assertThat(ctx.get("workoutName")).isEqualTo("Torso/Pierna");
        assertThat(ctx.get("dietId")).isNull();
        assertThat(ctx.get("notes")).isEqualTo("Molestia antigua en rodilla derecha");

        // A check-in this week makes the current week count.
        report(clientId, today, 80.1, "PENDING");
        Map<String, Object> after = get("/api/messages/clients/" + clientId + "/context", trainer).getBody();
        assertThat(after.get("adherenceWeeks")).isEqualTo(8);
        assertThat(after.get("reportedWeeks")).isEqualTo(4);
        assertThat(after.get("adherencePercent")).isEqualTo(50);
    }

    @Test
    void newClient_hasNoAdherenceYet_andNothingLogged() {
        Long clientId = createClient(trainer, "nuevo", "nuevo@mail.com", "nuevo123");

        Map<String, Object> ctx = get("/api/messages/clients/" + clientId + "/context", trainer).getBody();
        assertThat(ctx.get("adherencePercent")).isNull();
        assertThat(ctx.get("adherenceWeeks")).isEqualTo(0);
        assertThat(ctx.get("lastWorkoutOn")).isNull();
        assertThat(ctx.get("lastReport")).isNull();
        assertThat(ctx.get("workoutId")).isNull();
        assertThat(ctx.get("nextReviewDate")).isNotNull();
    }

    @Test
    void checkInsFromBeforeTheSignUp_countFromTheFirstOne() {
        Long clientId = createClient(trainer, "laura", "laura@mail.com", "laura123");   // joined today
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        report(clientId, monday.minusWeeks(3).plusDays(1), 67.0, "REVIEWED");
        report(clientId, monday.minusWeeks(1).plusDays(1), 66.5, "PENDING");

        Map<String, Object> ctx = get("/api/messages/clients/" + clientId + "/context", trainer).getBody();
        // Weeks -3, -2 and -1: two with a check-in.
        assertThat(ctx.get("adherenceWeeks")).isEqualTo(3);
        assertThat(ctx.get("reportedWeeks")).isEqualTo(2);
        assertThat(ctx.get("adherencePercent")).isEqualTo(67);
    }

    @Test
    void pausedSubscription_keepsThePlanButHasNoReview() {
        Long clientId = createClient(trainer, "pausa", "pausa@mail.com", "pausa123");
        jdbc.update("UPDATE subscriptions SET status = 'PAUSED' WHERE client_id = ?", clientId);

        Map<String, Object> ctx = get("/api/messages/clients/" + clientId + "/context", trainer).getBody();
        assertThat(ctx.get("planName")).isEqualTo("Premium");
        assertThat(ctx.get("subscriptionStatus")).isEqualTo("PAUSED");
        assertThat(ctx.get("nextReviewDate")).isNull();
    }

    @Test
    void onlyTheTrainerOfTheSameSpace_seesIt() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long realClient = createClient(trainer, "real", "real@mail.com", "real1234");
        Long testClient = createClient(test, "prueba", "prueba@mail.com", "prueba123");

        assertThat(get("/api/messages/clients/" + realClient + "/context", test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/messages/clients/" + testClient + "/context", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/messages/clients/" + testClient + "/context", test).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(get("/api/messages/clients/" + realClient + "/context", login("real", "real1234")).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
    }

    private void report(Long clientId, LocalDate day, double weight, String status) {
        Timestamp at = Timestamp.from(day.atTime(12, 0).atZone(clock.getZone()).toInstant());
        jdbc.update("INSERT INTO weekly_reports (client_id, weight, comments, status, reviewed_at, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                clientId, weight, "Semana " + day, status, "REVIEWED".equals(status) ? at : null, at);
    }

    private void workoutLog(Long clientId, LocalDate day, int dayNumber, String dayName) {
        jdbc.update("INSERT INTO workout_logs (client_id, workout_name, day_number, day_name, performed_on, created_at) "
                        + "VALUES (?, 'Torso/Pierna', ?, ?, ?, CURRENT_TIMESTAMP)",
                clientId, dayNumber, dayName, java.sql.Date.valueOf(day));
    }
}
