package com.adrifit.backend.task;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** "Recordar" in Seguimientos (mockup 22): POST /api/reviews/{clientId}/remind and POST /api/reviews/remind. */
class ReviewReminderIT extends AbstractIntegrationTest {

    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");
    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void remindOne_sendsTheEmailOnceADay_andTheScheduleShowsIt() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", 9); // weekly review, due 2 days ago

        ResponseEntity<Map<String, Object>> sent = post("/api/reviews/" + ana + "/remind", Map.of(), trainer);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(sent.getBody()).containsEntry("emailed", true).containsEntry("clientName", "Ana User");
        assertThat(sent.getBody().get("sentAt")).isNotNull();
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE client_id = ? AND type = 'REVIEW_REMINDER'", ana)).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM review_reminders WHERE client_id = ? AND channel = 'PUSH_EMAIL'", ana)).isEqualTo(1);
        assertThat(lastSentEmail("ana@mail.com")).contains("Tu revisión tocaba el").contains("/client/report");

        Map<String, Object> row = getList("/api/reviews/schedule", trainer).getBody().get(0);
        assertThat(row).containsEntry("remindedToday", true);
        assertThat(row.get("lastReminderAt")).isNotNull();

        ResponseEntity<Map<String, Object>> again = post("/api/reviews/" + ana + "/remind", Map.of(), trainer);
        assertThat(again.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(String.valueOf(again.getBody().get("message"))).contains("hoy");
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE client_id = ? AND type = 'REVIEW_REMINDER'", ana)).isEqualTo(1);

        // Yesterday's reminder doesn't block today's.
        jdbc.update("UPDATE review_reminders SET remind_day = ?, sent_at = ?", LocalDate.now(MADRID).minusDays(1),
                java.sql.Timestamp.from(java.time.Instant.now().minus(java.time.Duration.ofDays(1))));
        assertThat(getList("/api/reviews/schedule", trainer).getBody().get(0)).containsEntry("remindedToday", false);
        assertThat(post("/api/reviews/" + ana + "/remind", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void remindOne_isRefused_withACheckInWaiting_orWithoutPlan() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", 9);
        submitReport(login("ana", "secret123"), 70, null, 4);
        ResponseEntity<Map<String, Object>> refused = post("/api/reviews/" + ana + "/remind", Map.of(), trainer);
        assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(String.valueOf(refused.getBody().get("message"))).contains("esperando tu feedback");

        Long luis = client(trainer, "luis", 9);
        jdbc.update("DELETE FROM payments WHERE client_id = ?", luis);
        jdbc.update("DELETE FROM subscriptions WHERE client_id = ?", luis);
        assertThat(post("/api/reviews/" + luis + "/remind", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        assertThat(post("/api/reviews/999999/remind", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM review_reminders")).isZero();
    }

    @Test
    void remindAll_remindsTheOverdueWithoutCheckIn_andSkipsTheOnesRemindedToday() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", 9);      // overdue
        Long bea = client(trainer, "bea", 12);     // overdue, already reminded today
        Long carla = client(trainer, "carla", 9);  // overdue but her check-in is waiting for feedback
        Long dani = client(trainer, "dani", 2);    // not due yet
        post("/api/reviews/" + bea + "/remind", Map.of(), trainer);
        submitReport(login("carla", "secret123"), 60, null, 4);

        ResponseEntity<Map<String, Object>> res = post("/api/reviews/remind", Map.of(), trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(ids(res.getBody().get("reminded"))).containsExactly(ana);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) res.getBody().get("skipped");
        assertThat(skipped).hasSize(1);
        assertThat(skipped.get(0)).containsEntry("clientId", bea.intValue()).containsEntry("reason", "Ya se lo has recordado hoy");

        assertThat(count("SELECT COUNT(*) FROM review_reminders WHERE client_id = ?", ana)).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM review_reminders WHERE client_id IN (?, ?)", carla, dani)).isZero();
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE type = 'REVIEW_REMINDER'")).isEqualTo(2);
    }

    @Test
    void onlyTheTrainer_andOnlyHisSpace() {
        String real = trainerToken();
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                    + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)", TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long realClient = client(real, "real1", 9);
        Long testClient = client(test, "prueba1", 9);

        // The test trainer can't remind a real client (and the other way round)…
        assertThat(post("/api/reviews/" + realClient + "/remind", Map.of(), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/reviews/" + testClient + "/remind", Map.of(), real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        // …and "remind all" only reaches his own space.
        assertThat(ids(post("/api/reviews/remind", Map.of(), test).getBody().get("reminded"))).containsExactly(testClient);
        assertThat(getList("/api/reviews/schedule", real).getBody().get(0)).containsEntry("remindedToday", false);
        assertThat(getList("/api/reviews/schedule", test).getBody().get(0)).containsEntry("remindedToday", true);
        assertThat(ids(post("/api/reviews/remind", Map.of(), real).getBody().get("reminded"))).containsExactly(realClient);

        String client = login("real1", "secret123");
        assertThat(post("/api/reviews/" + realClient + "/remind", Map.of(), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(post("/api/reviews/remind", Map.of(), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Premium client (weekly review) whose subscription started that many days ago. */
    private Long client(String trainer, String username, int startedDaysAgo) {
        Long id = createClient(trainer, username, username + "@mail.com", "secret123");
        String first = Character.toUpperCase(username.charAt(0)) + username.substring(1);
        jdbc.update("UPDATE clients SET first_name = ? WHERE id = ?", first, id);
        jdbc.update("UPDATE subscriptions SET start_date = ? WHERE client_id = ?", LocalDate.now(MADRID).minusDays(startedDaysAgo), id);
        return id;
    }

    @SuppressWarnings("unchecked")
    private static List<Long> ids(Object rows) {
        return ((List<Map<String, Object>>) rows).stream().map(r -> ((Number) r.get("clientId")).longValue()).toList();
    }
}
