package com.adrifit.backend.payment;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.jobs.DailyJobs;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

class BankTransferIT extends AbstractIntegrationTest {

    @Autowired
    private DailyJobs dailyJobs;

    private String trainer;
    private String client;
    private Long clientId;
    private Long paymentId;

    @BeforeEach
    void setUp() {
        jdbc.update("DELETE FROM app_settings WHERE setting_key LIKE 'payments.bank.%'");
        trainer = trainerToken();
        clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        client = login("ana", "ana12345");
        paymentId = jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ?", Long.class, clientId);
    }

    @Test
    void bankDetails_exampleUntilTheTrainerSetsARealIban() {
        Map<String, Object> example = get("/api/payments/bank-details", client).getBody();
        assertThat(example).containsEntry("example", true).containsEntry("iban", "ES91 2100 0418 4502 0005 1332");

        assertThat(put("/api/payments/bank-details", Map.of("holder", "Adri", "iban", "ES00 1234"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(put("/api/payments/bank-details", Map.of("holder", "Adri", "iban", "ES7620770024003102575766"), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);

        ResponseEntity<Map<String, Object>> saved = put("/api/payments/bank-details",
                Map.of("holder", "Adrián Pérez", "iban", "es76 2077 0024 0031 0257 5766", "bankName", "Mi banco"), trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(get("/api/payments/bank-details", client).getBody())
                .containsEntry("example", false)
                .containsEntry("holder", "Adrián Pérez")
                .containsEntry("iban", "ES76 2077 0024 0031 0257 5766");
    }

    @Test
    void clientNotifiesTransfer_trainerConfirmsIt() {
        ResponseEntity<Map<String, Object>> sent = post("/api/payments/me/" + paymentId + "/transfer-sent", Map.of(), client);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(sent.getBody().get("status")).isEqualTo("PENDING");
        assertThat(sent.getBody().get("transferNotifiedAt")).isNotNull();

        ResponseEntity<Map<String, Object>> paid = post("/api/payments/" + paymentId + "/transfer",
                Map.of("notes", "Llegó el lunes"), trainer);
        assertThat(paid.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(paid.getBody()).containsEntry("status", "PAID").containsEntry("method", "TRANSFER");

        // Only the trainer confirms; clients can't mark their own payment as paid.
        assertThat(post("/api/payments/" + paymentId + "/transfer", Map.of(), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        // No payment emails: those are push notifications.
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE client_id = ? AND type LIKE 'PAYMENT%'", clientId)).isZero();
    }

    @Test
    void paymentReminders_twoDaysBefore_onTheDay_onceADay_notAfterTheTransferWasNotified() {
        // Due in 10 days (the next renewal is a month away: the runs below don't create charges).
        LocalDate due = LocalDate.now().plusDays(10);
        jdbc.update("UPDATE payments SET due_date = ? WHERE id = ?", due, paymentId);

        assertThat(dailyJobs.run(due.minusDays(2)).paymentRemindersSent()).isEqualTo(1);
        assertThat(dailyJobs.run(due).paymentRemindersSent()).isEqualTo(1);
        // A second run the same day doesn't send it again.
        assertThat(dailyJobs.run(due).paymentRemindersSent()).isZero();
        assertThat(dailyJobs.run(due.minusDays(5)).paymentRemindersSent()).isZero();
        assertThat(count("SELECT COUNT(*) FROM payment_reminders WHERE payment_id = ? AND automatic = TRUE", paymentId))
                .isEqualTo(2);

        post("/api/payments/me/" + paymentId + "/transfer-sent", Map.of(), client);
        assertThat(dailyJobs.run(due.plusDays(1)).paymentRemindersSent()).isZero();
    }

    @Test
    void reviewReminder_twoDaysBeforeTheCheckIn() {
        LocalDate today = LocalDate.now();
        // Premium: review every 7 days from the start → next review in 2 days.
        jdbc.update("UPDATE subscriptions SET start_date = ? WHERE client_id = ?", today.minusDays(5), clientId);
        DailyJobs.DailyJobResult result = dailyJobs.run(today);
        assertThat(result.reviewRemindersSent()).isEqualTo(1);
        assertThat(result.reviewTasksCreated()).isZero();
    }
}
