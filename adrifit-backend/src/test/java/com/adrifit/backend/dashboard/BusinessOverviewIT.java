package com.adrifit.backend.dashboard;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.common.config.ClockConfig;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * "Resumen del negocio" (screen 30): cancellations per month next to the new clients, special
 * prices, who has something pending or overdue, and all of it inside the trainer's space.
 */
class BusinessOverviewIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private static LocalDate today() {
        return LocalDate.now(ClockConfig.ZONE_ID);
    }

    @Test
    void cancellationsByMonth_countsRealCancellationsButNotPlanChanges() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345", "Básica");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        Long dave = createClient(trainer, "dave", "dave@mail.com", "dave12345");
        Long eve = createClient(trainer, "eve", "eve@mail.com", "eve12345");

        // Plan change: the old subscription is closed and a new one starts the same day.
        assertThat(put("/api/clients/" + carl + "/subscription", Map.of("planId", planId("Básica")), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        // Real cancellations: today, two months ago and before the 12 months.
        cancel(bob, trainer);
        cancel(dave, trainer);
        cancel(eve, trainer);
        LocalDate twoMonthsAgo = YearMonth.from(today()).minusMonths(2).atDay(10);
        jdbc.update("UPDATE subscriptions SET end_date = ? WHERE client_id = ? AND status = 'CANCELLED'", twoMonthsAgo, dave);
        jdbc.update("UPDATE subscriptions SET end_date = ? WHERE client_id = ? AND status = 'CANCELLED'",
                YearMonth.from(today()).minusMonths(12).atEndOfMonth(), eve);

        Map<String, Object> body = business(trainer);
        List<Map<String, Object>> cancellations = months(body, "cancellationsByMonth");
        assertThat(cancellations).hasSize(12);
        assertThat(cancellations).extracting(m -> m.get("month"))
                .containsExactlyElementsOf(months(body, "newClientsByMonth").stream().map(m -> m.get("month")).toList());
        assertThat(cancellations.get(11)).containsEntry("month", YearMonth.from(today()).toString()).containsEntry("count", 1);
        assertThat(cancellations.get(9)).containsEntry("month", YearMonth.from(twoMonthsAgo).toString()).containsEntry("count", 1);
        assertThat(cancellations.stream().mapToInt(m -> ((Number) m.get("count")).intValue()).sum()).isEqualTo(2);
        assertThat(body.get("cancellationsLast30Days")).isEqualTo(1);
        assertThat(body.get("newClientsLast30Days")).isEqualTo(5);
        assertThat(body.get("activeSubscriptions")).isEqualTo(2);
    }

    @Test
    void specialPricesAndWhoHasSomethingPendingOrOverdue() {
        String trainer = trainerToken();
        Long ana = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345", "Básica");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        assertThat(patch("/api/clients/" + ana + "/subscription/pricing", Map.of("customPrice", 85), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        Long carlPayment = jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ?", Long.class, carl);
        assertThat(post("/api/payments/" + carlPayment + "/transfer", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> body = business(trainer);
        assertThat(body.get("customPriceClients")).isEqualTo(1);
        assertThat(body.get("pendingClients")).isEqualTo(2);
        assertThat(body.get("overdueClients")).isEqualTo(0);
        assertThat(body.get("overdueClientName")).isNull();

        // One client overdue: the overview says who.
        jdbc.update("UPDATE clients SET first_name = 'Marta', last_name = 'Gil' WHERE id = ?", bob);
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ? AND status = 'PENDING'", today().minusDays(3), bob);
        body = business(trainer);
        assertThat(body.get("overdueClients")).isEqualTo(1);
        assertThat(body.get("overdueClientName")).isEqualTo("Marta Gil");
        assertThat(((Number) body.get("overdueAmount")).doubleValue()).isPositive();

        // Two clients overdue: only the number.
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ? AND status = 'PENDING'", today().minusDays(1), ana);
        body = business(trainer);
        assertThat(body.get("overdueClients")).isEqualTo(2);
        assertThat(body.get("overdueClientName")).isNull();
        assertThat(body.get("pendingClients")).isEqualTo(2);
    }

    @Test
    void eachTrainerOnlyCountsHisOwnSpace() {
        String real = trainerToken();
        if (jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE username = ?", Integer.class, TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);

        createClient(real, "real1", "real1@mail.com", "secret123");
        Long testGone = createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        Long testSpecial = createClient(test, "prueba2", "prueba2@mail.com", "secret123");
        jdbc.update("UPDATE clients SET first_name = 'Prueba', last_name = 'Vencida' WHERE id = ?", testSpecial);
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ? AND status = 'PENDING'", today().minusDays(2), testSpecial);
        cancel(testGone, test);
        assertThat(patch("/api/clients/" + testSpecial + "/subscription/pricing", Map.of("customPrice", 40), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);

        Map<String, Object> realView = business(real);
        assertThat(realView.get("cancellationsLast30Days")).isEqualTo(0);
        assertThat(months(realView, "cancellationsByMonth").get(11)).containsEntry("count", 0);
        assertThat(realView.get("customPriceClients")).isEqualTo(0);
        assertThat(realView.get("newClientsLast30Days")).isEqualTo(1);
        assertThat(realView.get("pendingClients")).isEqualTo(1);
        assertThat(realView.get("overdueClients")).isEqualTo(0);
        assertThat(realView.get("overdueClientName")).isNull();

        Map<String, Object> testView = business(test);
        assertThat(testView.get("cancellationsLast30Days")).isEqualTo(1);
        assertThat(months(testView, "cancellationsByMonth").get(11)).containsEntry("count", 1);
        assertThat(testView.get("customPriceClients")).isEqualTo(1);
        assertThat(testView.get("newClientsLast30Days")).isEqualTo(2);
        assertThat(testView.get("overdueClients")).isEqualTo(1);
        assertThat(testView.get("overdueClientName")).isEqualTo("Prueba Vencida");
    }

    private void cancel(Long clientId, String token) {
        assertThat(patch("/api/clients/" + clientId + "/subscription/status", Map.of("status", "CANCELLED"), token).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    private Map<String, Object> business(String token) {
        var response = get("/api/dashboard/business", token);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        return response.getBody();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> months(Map<String, Object> body, String key) {
        return (List<Map<String, Object>>) body.get(key);
    }
}
