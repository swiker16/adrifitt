package com.adrifit.backend.plan;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * "Planes" (screen 32): each plan's clients, income and history for the trainer only (the catalogue
 * is public), inside his space, and "Duplicar".
 */
class PlanCatalogIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void trainerSeesClientsIncomeAndHistoryOfEachPlan_nobodyElseDoes() {
        String trainer = trainerToken();
        Long ana = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        Long carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
        Long dave = createClient(trainer, "dave", "dave@mail.com", "dave12345", "Básica");
        Long eve = createClient(trainer, "eve", "eve@mail.com", "eve12345", "Básica");
        rename(ana, "Ana", "López");
        rename(bob, "Bruno", "Martín");
        rename(carl, "Carla", "Núñez");
        // Bob pays a special price; Carl is paused; Eve has left (history only).
        assertThat(patch("/api/clients/" + bob + "/subscription/pricing", Map.of("customPrice", 60), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        setStatus(carl, "PAUSED", trainer);
        setStatus(eve, "CANCELLED", trainer);
        // Ana is the newest client of the plan: first avatar.
        jdbc.update("UPDATE subscriptions SET start_date = ? WHERE client_id = ?",
                java.time.LocalDate.now(com.adrifit.backend.common.config.ClockConfig.ZONE_ID).minusDays(10), bob);
        Long empty = createPlan(trainer, "Sin clientes", true, false);

        List<Map<String, Object>> plans = getList("/api/plans?activeOnly=false", trainer).getBody();
        Map<String, Object> premium = stats(byName(plans, "Premium"));
        BigDecimal premiumMonthly = new BigDecimal(byName(plans, "Premium").get("monthlyPrice").toString());
        assertThat(premium.get("activeClients")).isEqualTo(2);
        assertThat(premium.get("pausedClients")).isEqualTo(1);
        assertThat(new BigDecimal(premium.get("mrr").toString())).isEqualByComparingTo(premiumMonthly.add(BigDecimal.valueOf(60)));
        assertThat(premium.get("subscriptionsCount")).isEqualTo(3);
        assertThat(premium.get("deletable")).isEqualTo(false);
        assertThat(samples(premium)).extracting(s -> s.get("initials")).containsExactly("AL", "BM");
        assertThat(samples(premium)).extracting(s -> s.get("name")).containsExactly("Ana López", "Bruno Martín");
        assertThat(samples(premium).get(0).get("id")).isEqualTo(ana.intValue());

        Map<String, Object> basica = stats(byName(plans, "Básica"));
        assertThat(basica.get("activeClients")).isEqualTo(1);
        assertThat(basica.get("subscriptionsCount")).isEqualTo(2);
        assertThat(samples(basica)).hasSize(1);

        Map<String, Object> none = stats(byName(plans, "Sin clientes"));
        assertThat(none.get("activeClients")).isEqualTo(0);
        assertThat(new BigDecimal(none.get("mrr").toString())).isEqualByComparingTo("0");
        assertThat(none.get("subscriptionsCount")).isEqualTo(0);
        assertThat(none.get("deletable")).isEqualTo(true);
        assertThat(samples(none)).isEmpty();

        // Same figures as the business overview (screen 30) and in the detail.
        List<Map<String, Object>> breakdown = list(get("/api/dashboard/business", trainer).getBody(), "plans");
        Map<String, Object> premiumRow = breakdown.stream().filter(r -> "Premium".equals(r.get("planName"))).findFirst().orElseThrow();
        assertThat(new BigDecimal(premiumRow.get("mrr").toString())).isEqualByComparingTo(new BigDecimal(premium.get("mrr").toString()));
        assertThat(premiumRow.get("activeClients")).isEqualTo(premium.get("activeClients"));
        assertThat(stats(get("/api/plans/" + empty, trainer).getBody())).containsEntry("deletable", true);

        // Visitors (the landing) and clients get the catalogue without the trainer's figures.
        assertThat(getList("/api/plans?activeOnly=false", null).getBody()).allSatisfy(p -> assertThat(p).doesNotContainKey("stats"));
        String client = login("ana", "ana12345");
        assertThat(getList("/api/plans", client).getBody()).allSatisfy(p -> assertThat(p).doesNotContainKey("stats"));
        assertThat(get("/api/plans/" + planId("Premium"), client).getBody()).doesNotContainKey("stats");
        assertThat(get("/api/subscriptions/me", client).getBody().get("plan")).asInstanceOf(
                org.assertj.core.api.InstanceOfAssertFactories.MAP).doesNotContainKey("stats");
    }

    @Test
    void eachTrainerOnlyCountsHisSpace_andAPlanUsedByTheTestSpaceCantBeDeleted() {
        String real = trainerToken();
        String test = testTrainerToken();
        Long shared = createPlan(real, "Compartido", true, true);
        createClient(real, "real1", "real1@mail.com", "secret123", "Compartido");
        Long testOnly = createPlan(real, "Solo pruebas", true, true);
        Long prueba = createClient(test, "prueba1", "prueba1@mail.com", "secret123", "Solo pruebas");
        rename(prueba, "Prueba", "Uno");

        Map<String, Object> realShared = stats(get("/api/plans/" + shared, real).getBody());
        assertThat(realShared.get("activeClients")).isEqualTo(1);
        Map<String, Object> testShared = stats(get("/api/plans/" + shared, test).getBody());
        assertThat(testShared.get("activeClients")).isEqualTo(0);
        assertThat(testShared.get("subscriptionsCount")).isEqualTo(0);
        assertThat(samples(testShared)).isEmpty();
        assertThat(testShared.get("deletable")).isEqualTo(false);

        Map<String, Object> realTestOnly = stats(byName(getList("/api/plans?activeOnly=false", real).getBody(), "Solo pruebas"));
        assertThat(realTestOnly.get("activeClients")).isEqualTo(0);
        assertThat(realTestOnly.get("subscriptionsCount")).isEqualTo(0);
        assertThat(new BigDecimal(realTestOnly.get("mrr").toString())).isEqualByComparingTo("0");
        assertThat(realTestOnly.get("deletable")).isEqualTo(false);
        Map<String, Object> testTestOnly = stats(byName(getList("/api/plans?activeOnly=false", test).getBody(), "Solo pruebas"));
        assertThat(testTestOnly.get("activeClients")).isEqualTo(1);
        assertThat(samples(testTestOnly)).extracting(s -> s.get("initials")).containsExactly("PU");

        // The real trainer can't delete it: the test client's subscription points to it.
        ResponseEntity<String> deleted = delete("/api/plans/" + testOnly, real);
        assertThat(deleted.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(deleted.getBody()).contains("historial");
        assertThat(count("SELECT COUNT(*) FROM plans WHERE id = ?", testOnly)).isEqualTo(1);
    }

    @Test
    void duplicate_makesAnInactiveCopyWithTheSameSettings() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long premiumId = planId("Premium");
        Map<String, Object> premium = get("/api/plans/" + premiumId, trainer).getBody();

        ResponseEntity<Map<String, Object>> first = post("/api/plans/" + premiumId + "/duplicate", Map.of(), trainer);
        assertThat(first.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(first.getHeaders().getLocation()).hasToString("/api/plans/" + id(first));
        Map<String, Object> copy = first.getBody();
        assertThat(copy.get("name")).isEqualTo("Premium (copia)");
        assertThat(copy.get("active")).isEqualTo(false);
        for (String key : List.of("description", "monthlyPrice", "quarterlyPrice", "semiannualPrice", "annualPrice", "prices",
                "features", "reviewFrequencyDays", "messagingEnabled", "analyticsEnabled", "pdfExportEnabled",
                "prioritySupport", "bodyMeasurements")) {
            assertThat(copy.get(key)).as(key).isEqualTo(premium.get(key));
        }
        assertThat(stats(copy)).containsEntry("activeClients", 0).containsEntry("subscriptionsCount", 0).containsEntry("deletable", true);
        // Not offered to clients until it is activated.
        assertThat(getList("/api/plans?activeOnly=true", null).getBody()).extracting(p -> p.get("name")).doesNotContain("Premium (copia)");

        assertThat(post("/api/plans/" + premiumId + "/duplicate", Map.of(), trainer).getBody().get("name")).isEqualTo("Premium (copia 2)");
        // A copy of a copy: next free number, not "(copia) (copia)".
        assertThat(post("/api/plans/" + id(first) + "/duplicate", Map.of(), trainer).getBody().get("name")).isEqualTo("Premium (copia 3)");

        // Long names still fit in 100 characters.
        Long longPlan = createPlan(trainer, "P".repeat(100), true, false);
        String longCopy = (String) post("/api/plans/" + longPlan + "/duplicate", Map.of(), trainer).getBody().get("name");
        assertThat(longCopy).hasSize(100).endsWith(" (copia)");

        // The copy can be deleted (no history); the original can't.
        assertThat(delete("/api/plans/" + id(first), trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(delete("/api/plans/" + premiumId, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    @Test
    void duplicate_onlyTheRealTrainer() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long premiumId = planId("Premium");
        long before = count("SELECT COUNT(*) FROM plans");

        assertThat(post("/api/plans/" + premiumId + "/duplicate", Map.of(), login("ana", "ana12345")).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(post("/api/plans/" + premiumId + "/duplicate", Map.of(), null).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(post("/api/plans/" + premiumId + "/duplicate", Map.of(), testTrainerToken()).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(post("/api/plans/999999/duplicate", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM plans")).isEqualTo(before);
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

    private void rename(Long clientId, String first, String last) {
        jdbc.update("UPDATE clients SET first_name = ?, last_name = ? WHERE id = ?", first, last, clientId);
    }

    private void setStatus(Long clientId, String status, String token) {
        assertThat(patch("/api/clients/" + clientId + "/subscription/status", Map.of("status", status), token).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    private static Map<String, Object> byName(List<Map<String, Object>> plans, String name) {
        return plans.stream().filter(p -> name.equals(p.get("name"))).findFirst()
                .orElseThrow(() -> new AssertionError("No plan " + name));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> stats(Map<String, Object> plan) {
        assertThat(plan).containsKey("stats");
        return (Map<String, Object>) plan.get("stats");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> samples(Map<String, Object> stats) {
        return (List<Map<String, Object>>) stats.get("sampleClients");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> body, String key) {
        return (List<Map<String, Object>>) body.get(key);
    }
}
