package com.adrifit.backend.plan;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Plan editor (screen 33): who a price change reaches at the next renewal, per billing period, in the
 * trainer's space only; and the name stays unique when a plan is renamed.
 */
class PlanEditorIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void countsCurrentSubscriptionsPerPeriod_withSpecialPriceAndCancellingApart() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        Long dave = createClient(trainer, "dave", "dave@mail.com", "dave12345");
        Long eve = createClient(trainer, "eve", "eve@mail.com", "eve12345");
        createClient(trainer, "frank", "frank@mail.com", "frank12345", "Básica");
        // Bob pays a special price (and is leaving: he still counts as special price, not as "cancelling").
        assertThat(patch("/api/clients/" + bob + "/subscription/pricing", Map.of("customPrice", 60), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        // Carl pays every quarter and is paused; Dave leaves at his renewal; Eve has left.
        setStatus(carl, "PAUSED", trainer);
        jdbc.update("UPDATE subscriptions SET billing_period = 'QUARTERLY' WHERE client_id = ?", carl);
        jdbc.update("UPDATE subscriptions SET cancel_at_period_end = TRUE WHERE client_id IN (?, ?)", dave, bob);
        setStatus(eve, "CANCELLED", trainer);

        List<Map<String, Object>> impact = getList("/api/plans/" + planId("Premium") + "/impact", trainer).getBody();
        assertThat(impact).extracting(r -> r.get("period")).containsExactly("MONTHLY", "QUARTERLY", "SEMIANNUAL", "ANNUAL");
        assertThat(row(impact, "MONTHLY")).containsEntry("activeSubscriptions", 3).containsEntry("withCustomPrice", 1)
                .containsEntry("cancelling", 1);
        assertThat(row(impact, "QUARTERLY")).containsEntry("activeSubscriptions", 1).containsEntry("withCustomPrice", 0)
                .containsEntry("cancelling", 0);
        assertThat(row(impact, "ANNUAL")).containsEntry("activeSubscriptions", 0).containsEntry("withCustomPrice", 0)
                .containsEntry("cancelling", 0);

        // Another plan only counts its own subscriptions.
        assertThat(row(getList("/api/plans/" + planId("Básica") + "/impact", trainer).getBody(), "MONTHLY"))
                .containsEntry("activeSubscriptions", 1);
    }

    @Test
    void eachTrainerOnlyCountsHisSpace() {
        String real = trainerToken();
        String test = testTrainerToken();
        createClient(real, "real1", "real1@mail.com", "secret123");
        createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        createClient(test, "prueba2", "prueba2@mail.com", "secret123");
        Long premium = planId("Premium");

        assertThat(row(getList("/api/plans/" + premium + "/impact", real).getBody(), "MONTHLY"))
                .containsEntry("activeSubscriptions", 1);
        assertThat(row(getList("/api/plans/" + premium + "/impact", test).getBody(), "MONTHLY"))
                .containsEntry("activeSubscriptions", 2);
    }

    @Test
    void onlyTheTrainer_andTheMissingPlanIsNotFound() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long premium = planId("Premium");

        assertThat(get("/api/plans/" + premium + "/impact", login("ana", "ana12345")).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        // GET /api/plans/** is public (the catalogue): a visitor gets past the URL rules and is refused here.
        assertThat(get("/api/plans/" + premium + "/impact", null).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/plans/999999/impact", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void renamingAPlanToAnotherPlansName_isRefused() {
        String trainer = trainerToken();
        // A plan of its own: the seeded Básica and Premium must keep their names for the other tests.
        Long online = createPlan(trainer, "Online", true, false);
        Map<String, Object> body = new java.util.HashMap<>(Map.of(
                "name", "premium", "monthlyPrice", 45, "reviewFrequencyDays", 30,
                "messagingEnabled", true, "analyticsEnabled", false, "pdfExportEnabled", false,
                "prioritySupport", false, "active", true, "bodyMeasurements", false));

        ResponseEntity<Map<String, Object>> taken = put("/api/plans/" + online, body, trainer);
        assertThat(taken.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(taken.getBody().get("message")).isEqualTo("Ya existe un plan con ese nombre");
        assertThat(count("SELECT COUNT(*) FROM plans WHERE LOWER(name) = 'premium'")).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM plans WHERE name = 'Online'")).isEqualTo(1);

        // Its own name (in any case) is fine.
        body.put("name", "ONLINE");
        ResponseEntity<Map<String, Object>> saved = put("/api/plans/" + online, body, trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(saved.getBody().get("name")).isEqualTo("ONLINE");
    }

    // ── helpers ──────────────────────────────────────────────────────────────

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

    private static Map<String, Object> row(List<Map<String, Object>> impact, String period) {
        return impact.stream().filter(r -> period.equals(r.get("period"))).findFirst()
                .orElseThrow(() -> new AssertionError("No row for " + period));
    }
}
