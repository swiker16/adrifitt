package com.adrifit.backend.plan;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Plan detail (screen 34): the clients with a current subscription to the plan, with their period,
 * what they pay, next renewal and warnings, in the trainer's space only.
 */
class PlanSubscribersIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void listsCurrentSubscribers_withWhatTheyPayAndTheirWarnings() {
        String trainer = trainerToken();
        Long ana = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        Long eve = createClient(trainer, "eve", "eve@mail.com", "eve12345");
        createClient(trainer, "frank", "frank@mail.com", "frank12345", "Básica");
        name(ana, "Ana", "Martín");
        name(bob, "Bob", "Gil");
        name(carl, "Carl", "Sanz");
        // Bob pays a special price, leaves at his renewal and owes an old charge.
        assertThat(patch("/api/clients/" + bob + "/subscription/pricing", Map.of("customPrice", 60), trainer)
                .getStatusCode()).isEqualTo(HttpStatus.OK);
        jdbc.update("UPDATE subscriptions SET cancel_at_period_end = TRUE WHERE client_id = ?", bob);
        jdbc.update("UPDATE payments SET due_date = DATE '2020-01-15' WHERE client_id = ?", bob);
        // Carl is paused and pays every quarter; Eve has left (not a current subscription).
        setStatus(carl, "PAUSED", trainer);
        jdbc.update("UPDATE subscriptions SET billing_period = 'QUARTERLY' WHERE client_id = ?", carl);
        setStatus(eve, "CANCELLED", trainer);

        List<Map<String, Object>> list = getList("/api/plans/" + planId("Premium") + "/subscribers", trainer).getBody();

        // Active ones first, by name; then the paused one. Frank (Básica) and Eve (cancelled) are not there.
        assertThat(list).extracting(r -> r.get("firstName")).containsExactly("Ana", "Bob", "Carl");
        Map<String, Object> a = list.get(0);
        assertThat(a).containsEntry("clientId", ana.intValue()).containsEntry("lastName", "Martín")
                .containsEntry("status", "ACTIVE").containsEntry("billingPeriod", "MONTHLY")
                .containsEntry("customPrice", null).containsEntry("cancelAtPeriodEnd", false)
                // Her first charge is due today: pending, not overdue.
                .containsEntry("hasOverduePayment", false);
        assertThat(a.get("startDate")).isNotNull();
        assertThat(a.get("renewalDate")).isNotNull();
        double premium = jdbc.queryForObject("SELECT monthly_price FROM plans WHERE name = 'Premium'", Double.class);
        assertThat(((Number) a.get("effectivePrice")).doubleValue()).isEqualTo(premium);
        assertThat(((Number) a.get("monthlyEquivalent")).doubleValue()).isEqualTo(premium);

        Map<String, Object> b = list.get(1);
        assertThat(((Number) b.get("customPrice")).doubleValue()).isEqualTo(60.0);
        assertThat(((Number) b.get("effectivePrice")).doubleValue()).isEqualTo(60.0);
        assertThat(b).containsEntry("cancelAtPeriodEnd", true).containsEntry("hasOverduePayment", true);

        assertThat(list.get(2)).containsEntry("status", "PAUSED").containsEntry("billingPeriod", "QUARTERLY");

        // A plan nobody has: empty list.
        Long online = createPlan(trainer, "Online", true, false);
        assertThat(getList("/api/plans/" + online + "/subscribers", trainer).getBody()).isEmpty();
    }

    @Test
    void eachTrainerOnlySeesHisSpace() {
        String real = trainerToken();
        String test = testTrainerToken();
        Long realClient = createClient(real, "real1", "real1@mail.com", "secret123");
        Long p1 = createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        Long p2 = createClient(test, "prueba2", "prueba2@mail.com", "secret123");
        // An overdue charge in the test space does not leak into the real one.
        jdbc.update("UPDATE payments SET due_date = DATE '2020-01-15' WHERE client_id = ?", p1);
        Long premium = planId("Premium");

        List<Map<String, Object>> mine = getList("/api/plans/" + premium + "/subscribers", real).getBody();
        assertThat(mine).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(realClient);
        assertThat(mine.get(0)).containsEntry("hasOverduePayment", false);

        List<Map<String, Object>> theirs = getList("/api/plans/" + premium + "/subscribers", test).getBody();
        assertThat(theirs).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactlyInAnyOrder(p1, p2);
        assertThat(theirs).filteredOn(r -> ((Number) r.get("clientId")).longValue() == p1)
                .extracting(r -> r.get("hasOverduePayment")).containsExactly(true);
    }

    @Test
    void onlyTheTrainer_andTheMissingPlanIsNotFound() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long premium = planId("Premium");

        assertThat(get("/api/plans/" + premium + "/subscribers", login("ana", "ana12345")).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        // GET /api/plans/** is public (the catalogue): a visitor gets past the URL rules and is refused here.
        assertThat(get("/api/plans/" + premium + "/subscribers", null).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/plans/999999/subscribers", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private void name(Long clientId, String first, String last) {
        jdbc.update("UPDATE clients SET first_name = ?, last_name = ? WHERE id = ?", first, last, clientId);
    }

    private String testTrainerToken() {
        if (jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE username = ?", Integer.class, TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }

    private void setStatus(Long clientId, String status, String token) {
        assertThat(patch("/api/clients/" + clientId + "/subscription/status", Map.of("status", status), token).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }
}
