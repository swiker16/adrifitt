package com.adrifit.backend.payment;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.common.config.ClockConfig;
import com.adrifit.backend.jobs.DailyJobs;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Cobros (screen 31): "Recordar" one charge or several (push + PAYMENT_DUE e-mail, once a day), the
 * reminders kept for the history of the charge, the plan of renewal charges and the new summary figures,
 * all inside the trainer's space.
 */
class PaymentRemindersIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Autowired
    private DailyJobs dailyJobs;

    private String trainer;
    private Long ana;
    private Long anaPayment;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        ana = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        anaPayment = firstPayment(ana);
    }

    private static LocalDate today() {
        return LocalDate.now(ClockConfig.ZONE_ID);
    }

    private Long firstPayment(Long clientId) {
        return jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ?", Long.class, clientId);
    }

    private void dueOn(Long paymentId, LocalDate due) {
        jdbc.update("UPDATE payments SET due_date = ? WHERE id = ?", due, paymentId);
    }

    private Map<String, Object> row(Long paymentId) {
        return getList("/api/payments", trainer).getBody().stream()
                .filter(p -> ((Number) p.get("id")).longValue() == paymentId).findFirst().orElseThrow();
    }

    @Test
    void remind_sendsThePushAndTheEmailNow_onlyOnceADay() {
        dueOn(anaPayment, today().minusDays(3));

        ResponseEntity<Map<String, Object>> reminded = post("/api/payments/" + anaPayment + "/remind", Map.of(), trainer);

        assertThat(reminded.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(reminded.getBody()).containsEntry("lastReminderAutomatic", false).containsEntry("remindedToday", true);
        assertThat(reminded.getBody().get("lastReminderAt")).isNotNull();
        assertThat(jdbc.queryForMap("SELECT automatic, channel, title, remind_day FROM payment_reminders WHERE payment_id = ?",
                anaPayment))
                .containsEntry("automatic", false)
                .containsEntry("channel", "PUSH_EMAIL")
                .containsEntry("title", "Tienes un pago vencido");
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE client_id = ? AND type = 'PAYMENT_DUE'", ana)).isEqualTo(1);
        assertThat(lastSentEmail("ana@mail.com")).contains("ya ha vencido").contains("/client/subscription");

        // Once a day per charge.
        ResponseEntity<Map<String, Object>> again = post("/api/payments/" + anaPayment + "/remind", Map.of(), trainer);
        assertThat(again.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) again.getBody().get("message")).contains("hoy");
        assertThat(count("SELECT COUNT(*) FROM payment_reminders WHERE payment_id = ?", anaPayment)).isEqualTo(1);

        // The list and the history say it.
        assertThat(row(anaPayment)).containsEntry("remindedToday", true).containsEntry("lastReminderAutomatic", false);
        List<Map<String, Object>> history = getList("/api/payments/" + anaPayment + "/reminders", trainer).getBody();
        assertThat(history).hasSize(1);
        assertThat(history.get(0)).containsEntry("automatic", false).containsEntry("channel", "PUSH_EMAIL")
                .containsEntry("title", "Tienes un pago vencido");
    }

    @Test
    void remind_onlyPendingChargesWhoseTransferWasNotAnnounced() {
        String client = login("ana", "ana12345");
        assertThat(post("/api/payments/" + anaPayment + "/remind", Map.of(), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);

        post("/api/payments/me/" + anaPayment + "/transfer-sent", Map.of(), client);
        ResponseEntity<Map<String, Object>> announced = post("/api/payments/" + anaPayment + "/remind", Map.of(), trainer);
        assertThat(announced.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) announced.getBody().get("message")).contains("transferencia");

        post("/api/payments/" + anaPayment + "/transfer", Map.of(), trainer);
        ResponseEntity<Map<String, Object>> paid = post("/api/payments/" + anaPayment + "/remind", Map.of(), trainer);
        assertThat(paid.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) paid.getBody().get("message")).contains("pendientes");

        assertThat(count("SELECT COUNT(*) FROM payment_reminders")).isZero();
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE type = 'PAYMENT_DUE'")).isZero();
    }

    @Test
    void remindMany_remindsTheOnesItCan_andSaysWhyNotForTheRest() {
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        Long bobPayment = firstPayment(bob);
        Long carlPayment = firstPayment(carl);
        post("/api/payments/" + bobPayment + "/remind", Map.of(), trainer);
        post("/api/payments/" + carlPayment + "/cash", Map.of(), trainer);
        dueOn(anaPayment, today().plusDays(4));

        ResponseEntity<Map<String, Object>> result = post("/api/payments/remind",
                Map.of("ids", List.of(anaPayment, bobPayment, carlPayment, 999_999L, anaPayment)), trainer);

        assertThat(result.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> reminded = (List<Map<String, Object>>) result.getBody().get("reminded");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> skipped = (List<Map<String, Object>>) result.getBody().get("skipped");
        assertThat(reminded).extracting(p -> ((Number) p.get("id")).longValue()).containsExactly(anaPayment);
        assertThat(reminded.get(0)).containsEntry("remindedToday", true).containsEntry("clientName", "Test User");
        assertThat(skipped).extracting(s -> ((Number) s.get("id")).longValue()).containsExactly(bobPayment, carlPayment, 999_999L);
        assertThat((String) skipped.get(0).get("reason")).contains("hoy");
        assertThat((String) skipped.get(1).get("reason")).contains("pendientes");
        assertThat((String) skipped.get(2).get("reason")).contains("No se ha encontrado");
        assertThat(jdbc.queryForObject("SELECT title FROM payment_reminders WHERE payment_id = ?", String.class, anaPayment))
                .isEqualTo("Recordatorio de pago");
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE type = 'PAYMENT_DUE'")).isEqualTo(2);

        assertThat(post("/api/payments/remind", Map.of("ids", List.of()), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void automaticReminders_areKept_andDontUseUpTheManualOne() {
        dueOn(anaPayment, today());
        assertThat(dailyJobs.run(today()).paymentRemindersSent()).isEqualTo(1);

        assertThat(row(anaPayment)).containsEntry("lastReminderAutomatic", true).containsEntry("remindedToday", false);
        List<Map<String, Object>> history = getList("/api/payments/" + anaPayment + "/reminders", trainer).getBody();
        assertThat(history).singleElement().satisfies(r -> assertThat(r)
                .containsEntry("automatic", true).containsEntry("channel", "PUSH").containsEntry("title", "Hoy vence tu pago"));

        // The trainer can still remind it by hand (with the e-mail); then that one is the latest.
        assertThat(post("/api/payments/" + anaPayment + "/remind", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(row(anaPayment)).containsEntry("lastReminderAutomatic", false).containsEntry("remindedToday", true);
        assertThat(getList("/api/payments/" + anaPayment + "/reminders", trainer).getBody())
                .extracting(r -> r.get("title")).containsExactly("Hoy vence tu pago", "Hoy vence tu pago");
        // Paid charges don't carry reminder data in the list.
        post("/api/payments/" + anaPayment + "/transfer", Map.of(), trainer);
        assertThat(row(anaPayment).get("lastReminderAt")).isNull();
    }

    @Test
    void list_bringsThePlanOfRenewalCharges() {
        ResponseEntity<Map<String, Object>> manual = post("/api/payments",
                Map.of("clientId", ana, "amount", 30, "concept", "Sesión presencial extra"), trainer);
        assertThat(manual.getStatusCode()).isEqualTo(HttpStatus.CREATED);

        assertThat(row(anaPayment)).containsEntry("planName", "Premium").containsEntry("billingPeriod", "MONTHLY");
        assertThat(row(id(manual))).containsEntry("planName", null).containsEntry("billingPeriod", null);
        assertThat(getList("/api/clients/" + ana + "/payments", trainer).getBody())
                .extracting(p -> p.get("planName")).containsExactlyInAnyOrder("Premium", null);
    }

    @Test
    void summary_countsAnnouncedTransfers_andTheOldestOverdueCharge() {
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        dueOn(anaPayment, today().minusDays(5));
        dueOn(firstPayment(carl), today().minusDays(2));
        post("/api/payments/me/" + firstPayment(bob) + "/transfer-sent", Map.of(), login("bob", "bob12345"));
        Number bobAmount = (Number) row(firstPayment(bob)).get("amount");

        Map<String, Object> summary = get("/api/payments/summary", trainer).getBody();

        assertThat(summary).containsEntry("transferNotifiedCount", 1).containsEntry("oldestOverdueDays", 5)
                .containsEntry("overdueCount", 2).containsEntry("pendingCount", 3);
        assertThat(((Number) summary.get("transferNotifiedAmount")).doubleValue()).isEqualTo(bobAmount.doubleValue());

        post("/api/payments/" + anaPayment + "/cash", Map.of(), trainer);
        post("/api/payments/" + firstPayment(carl) + "/cash", Map.of(), trainer);
        assertThat(get("/api/payments/summary", trainer).getBody()).containsEntry("oldestOverdueDays", 0);
    }

    @Test
    void testSpace_cannotRemindNorSeeTheRemindersOfRealCharges() {
        dueOn(anaPayment, today().minusDays(1));
        dailyJobs.run(today());
        String test = testTrainerToken();

        assertThat(post("/api/payments/" + anaPayment + "/remind", Map.of(), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/payments/" + anaPayment + "/reminders", test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        ResponseEntity<Map<String, Object>> many = post("/api/payments/remind", Map.of("ids", List.of(anaPayment)), test);
        assertThat(many.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat((List<?>) many.getBody().get("reminded")).isEmpty();
        assertThat((List<?>) many.getBody().get("skipped")).hasSize(1);
        assertThat(count("SELECT COUNT(*) FROM payment_reminders WHERE automatic = FALSE")).isZero();

        // Its own clients work as usual.
        Long prueba = createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        Long pruebaPayment = firstPayment(prueba);
        assertThat(post("/api/payments/" + pruebaPayment + "/remind", Map.of(), test).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(post("/api/payments/" + pruebaPayment + "/remind", Map.of(), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(getList("/api/payments", test).getBody()).singleElement()
                .satisfies(p -> assertThat(p).containsEntry("remindedToday", true));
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
