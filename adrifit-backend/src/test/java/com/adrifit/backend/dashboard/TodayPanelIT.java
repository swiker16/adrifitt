package com.adrifit.backend.dashboard;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** Trainer's "Hoy" panel (GET /api/dashboard/trainer): clients at risk, pending lists and this week. */
class TodayPanelIT extends AbstractIntegrationTest {

    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");
    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void atRiskClients_redForTrainingOrCheckIns_amberForLowTrainingOrOverduePayment() {
        String trainer = trainerToken();
        LocalDate today = LocalDate.now(MADRID);
        Long workout4 = workout(trainer, "Torso pierna", 4, null);
        Long workout2 = workout(trainer, "Full body", 2, null);

        // Ana: has a routine and logged her last session 12 days ago -> red.
        Long ana = client(trainer, "ana", "Ana", 30);
        assign(trainer, ana, workout4, 30);
        logs(ana, today.minusDays(12), today.minusDays(14), today.minusDays(20));
        submitReport(login("ana", "secret123"), 70.0, null, 4);

        // Bea: trains, but 2 days of the 8 of her routine in the last 2 weeks -> amber.
        Long bea = client(trainer, "bea", "Bea", 30);
        assign(trainer, bea, workout4, 30);
        logs(bea, today.minusDays(2), today.minusDays(9), today.minusDays(16), today.minusDays(17), today.minusDays(18));
        submitReport(login("bea", "secret123"), 60.0, null, 4);

        // Carla: trains as planned -> not at risk.
        Long carla = client(trainer, "carla", "Carla", 30);
        assign(trainer, carla, workout2, 30);
        logs(carla, today.minusDays(1), today.minusDays(4), today.minusDays(8), today.minusDays(11));
        submitReport(login("carla", "secret123"), 55.0, null, 4);

        // Dani: no routine, started 20 days ago on a weekly check-in and never sent one -> red (2 missed).
        Long dani = client(trainer, "dani", "Dani", 20);

        // Eva: no routine, sent her check-in, but a payment 5 days overdue -> amber.
        Long eva = client(trainer, "eva", "Eva", 10);
        submitReport(login("eva", "secret123"), 58.0, null, 4);
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ?", today.minusDays(5), eva);

        // Fede: just started (2 days ago), routine assigned yesterday, nothing logged -> not at risk yet.
        Long fede = client(trainer, "fede", "Fede", 2);
        assign(trainer, fede, workout4, 1);

        Map<String, Object> dash = get("/api/dashboard/trainer", trainer).getBody();
        List<Map<String, Object>> risk = list(dash, "atRiskClients");
        assertThat(risk).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(ana, dani, bea, eva);

        Map<String, Object> a = byClient(risk, ana);
        assertThat(a).containsEntry("level", "HIGH").containsEntry("daysWithoutTraining", 12)
                .containsEntry("lastTrainedOn", today.minusDays(12).toString()).containsEntry("missedCheckIns", 0)
                .containsEntry("routineDaysPerWeek", 4).containsEntry("overduePayment", false).containsEntry("messagingEnabled", true);
        // Last 4 weeks (7-day blocks ending today), oldest first: — | days -20 and -14 | day -12 | —.
        assertThat(a.get("weeklyTraining")).isEqualTo(List.of(0, 2, 1, 0));

        Map<String, Object> d = byClient(risk, dani);
        assertThat(d).containsEntry("level", "HIGH").containsEntry("missedCheckIns", 2).containsEntry("daysWithoutTraining", null);

        Map<String, Object> b = byClient(risk, bea);
        assertThat(b).containsEntry("level", "MEDIUM").containsEntry("trainedDays", 2).containsEntry("windowDays", 14)
                .containsEntry("daysWithoutTraining", 2).containsEntry("overduePayment", false);

        Map<String, Object> e = byClient(risk, eva);
        assertThat(e).containsEntry("level", "MEDIUM").containsEntry("overduePayment", true).containsEntry("missedCheckIns", 0);

        // The overdue payment is also in the pending list, with how long it has been due.
        List<Map<String, Object>> overdue = list(dash, "overduePayments");
        assertThat(overdue).hasSize(1);
        assertThat(overdue.get(0)).containsEntry("clientFirstName", "Eva").containsEntry("daysOverdue", 5)
                .containsEntry("dueDate", today.minusDays(5).toString());

        assertThat(risk).extracting(r -> ((Number) r.get("clientId")).longValue()).doesNotContain(carla, fede);
    }

    @Test
    void pendingLists_checkInExtras_unreadChats_videos_endingRoutines_requests_andThisWeek() {
        String trainer = trainerToken();
        LocalDate today = LocalDate.now(MADRID);
        Long laura = client(trainer, "laura", "Laura", 3);
        String lauraToken = login("laura", "secret123");
        assertThat(submitReport(lauraToken, 67.2, "primera", 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(submitReport(lauraToken, 66.8, "Me he notado con más energía", 5).getStatusCode()).isEqualTo(HttpStatus.CREATED);

        post("/api/messages/me", Map.of("content", "Hola"), lauraToken);
        post("/api/messages/me", Map.of("content", "¿Está bien la bajada en la sentadilla?"), lauraToken);

        jdbc.update("INSERT INTO technique_videos (client_id, source, exercise_name, note, storage_key, content_type, file_size, created_at) "
                + "VALUES (?, 'CLIENT', 'Sentadilla', 'Noto la rodilla', 'videos/x.mp4', 'video/mp4', 10, ?)", laura,
                Timestamp.from(Instant.now().minus(1, ChronoUnit.HOURS)));

        // 8-week routine assigned 54 days ago: its last day is tomorrow.
        Long ana = client(trainer, "ana", "Ana", 60);
        assign(trainer, ana, workout(trainer, "Hipertrofia 4 días", 4, 8), 54);
        // Same routine, assigned 10 days ago: ends in 7 weeks, not listed.
        Long bea = client(trainer, "bea", "Bea", 60);
        assign(trainer, bea, workout(trainer, "Fuerza", 3, 8), 10);

        post("/api/public/leads", Map.of("firstName", "Javier", "lastName", "López", "email", "javier@mail.com", "phone", "600111222",
                "objective", "Perder grasa y ganar fuerza", "consent", true, "sex", "HOMBRE"), null);

        Map<String, Object> dash = get("/api/dashboard/trainer", trainer).getBody();

        Map<String, Object> report = list(dash, "reportsWithoutFeedback").get(0);
        assertThat(report).containsEntry("checkInNumber", 2).containsEntry("photoCount", 5)
                .containsEntry("comments", "Me he notado con más energía");
        assertThat(((Number) report.get("weightChange")).doubleValue()).isEqualTo(-0.4);
        assertThat(list(dash, "reportsWithoutFeedback").get(1)).containsEntry("checkInNumber", 1).containsEntry("weightChange", null);

        List<Map<String, Object>> chats = list(dash, "unreadConversations");
        assertThat(chats).hasSize(1);
        assertThat(chats.get(0)).containsEntry("clientFirstName", "Laura").containsEntry("unreadCount", 2)
                .containsEntry("lastMessage", "¿Está bien la bajada en la sentadilla?");

        List<Map<String, Object>> videos = list(dash, "videosToReview");
        assertThat(videos).hasSize(1);
        assertThat(videos.get(0)).containsEntry("exerciseName", "Sentadilla").containsEntry("note", "Noto la rodilla");

        List<Map<String, Object>> ending = list(dash, "endingWorkouts");
        assertThat(ending).hasSize(1);
        assertThat(ending.get(0)).containsEntry("clientId", ana.intValue()).containsEntry("workoutName", "Hipertrofia 4 días")
                .containsEntry("durationWeeks", 8).containsEntry("weeksCompleted", 7)
                .containsEntry("endsOn", today.plusDays(1).toString());
        assertThat(dash.get("endingWorkoutsCount")).isEqualTo(1);
        assertThat(ending).extracting(w -> w.get("clientId")).doesNotContain(bea.intValue());

        List<Map<String, Object>> leads = list(dash, "leadsToReview");
        assertThat(leads).hasSize(1);
        assertThat(leads.get(0)).containsEntry("firstName", "Javier").containsEntry("status", "NEW")
                .containsEntry("objective", "Perder grasa y ganar fuerza");

        // This week: the three first payments (due today, created with each client) and Laura's sent check-in.
        List<Map<String, Object>> agenda = list(dash, "weekAgenda");
        assertThat(agenda).filteredOn(i -> "PAYMENT".equals(i.get("type")) && today.toString().equals(i.get("date"))).hasSize(3);
        assertThat(((Number) dash.get("pendingThisMonthAmount")).doubleValue()).isEqualTo(3 * 143.0);
        // Laura sent this week; Ana and Bea started 60 days ago and never sent one (due, not sent).
        assertThat(dash.get("checkInsDueThisWeek")).isEqualTo(3);
        assertThat(dash.get("checkInsSentThisWeek")).isEqualTo(1);

        // The panel shows the whole month: a payment due on the last day of the month is in the agenda too.
        LocalDate lastOfMonth = today.withDayOfMonth(today.lengthOfMonth());
        jdbc.update("UPDATE payments SET due_date = ? WHERE id = (SELECT MIN(id) FROM payments WHERE status = 'PENDING')", lastOfMonth);
        Map<String, Object> later = get("/api/dashboard/trainer", trainer).getBody();
        assertThat(list(later, "weekAgenda")).anySatisfy(i -> assertThat(i).containsEntry("type", "PAYMENT")
                .containsEntry("date", lastOfMonth.toString()));
    }

    @Test
    void eachTrainerOnlySeesHisOwnSpace() {
        String real = trainerToken();
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                    + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)", TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);

        Long realClient = client(real, "real1", "Real", 20);
        Long testClient = client(test, "prueba1", "Prueba", 20);
        post("/api/messages/me", Map.of("content", "Hola desde pruebas"), login("prueba1", "secret123"));
        jdbc.update("UPDATE payments SET due_date = ?", LocalDate.now(MADRID).minusDays(3));
        assign(real, realClient, workout(real, "Real 8 semanas", 3, 8), 55);
        assign(test, testClient, workout(test, "Prueba 8 semanas", 3, 8), 55);

        Map<String, Object> realDash = get("/api/dashboard/trainer", real).getBody();
        Map<String, Object> testDash = get("/api/dashboard/trainer", test).getBody();
        for (String key : List.of("atRiskClients", "overduePayments", "endingWorkouts")) {
            assertThat(list(realDash, key)).as(key).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(realClient);
            assertThat(list(testDash, key)).as(key).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(testClient);
        }
        assertThat(list(realDash, "unreadConversations")).isEmpty();
        assertThat(list(testDash, "unreadConversations")).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(testClient);
        assertThat(list(realDash, "weekAgenda")).allSatisfy(i -> assertThat(((Number) i.get("clientId")).longValue()).isEqualTo(realClient));
        assertThat(list(testDash, "weekAgenda")).allSatisfy(i -> assertThat(((Number) i.get("clientId")).longValue()).isEqualTo(testClient));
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
        Map<String, Object> body = new java.util.HashMap<>();
        body.put("name", name);
        body.put("daysPerWeek", daysPerWeek);
        body.put("durationWeeks", weeks);
        body.put("exercises", List.of(Map.of("exerciseName", "Sentadilla", "sets", 3, "reps", 8, "orderIndex", 0, "dayNumber", 1)));
        var response = post("/api/workouts", body, trainer);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(response);
    }

    private void assign(String trainer, Long clientId, Long workoutId, int daysAgo) {
        assertThat(post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer).getStatusCode().is2xxSuccessful()).isTrue();
        jdbc.update("UPDATE client_workouts SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                Timestamp.from(LocalDate.now(MADRID).minusDays(daysAgo).atTime(10, 0).atZone(MADRID).toInstant()), clientId);
    }

    private void logs(Long clientId, LocalDate... days) {
        for (LocalDate day : days) {
            jdbc.update("INSERT INTO workout_logs (client_id, workout_name, day_number, performed_on, created_at) VALUES (?, 'Rutina', 1, ?, ?)",
                    clientId, day, Timestamp.from(Instant.now()));
        }
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> dash, String key) {
        return (List<Map<String, Object>>) dash.get(key);
    }

    private static Map<String, Object> byClient(List<Map<String, Object>> rows, Long clientId) {
        return rows.stream().filter(r -> ((Number) r.get("clientId")).longValue() == clientId).findFirst().orElseThrow();
    }
}
