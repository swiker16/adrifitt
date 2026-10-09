package com.adrifit.backend.landing;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Open spots of the month on the landing (GET /api/public/availability), set by the trainer. */
class LandingAvailabilityIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void withoutANumber_theLandingShowsNoCount_andOnlyTheMethodsClientsCanReallyUse() {
        ResponseEntity<Map<String, Object>> res = get("/api/public/availability", null);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("openSpots", null);
        // Same list as the app's payment screen (card/Bizum only with a gateway that charges them), never cash.
        @SuppressWarnings("unchecked")
        List<String> methods = (List<String>) res.getBody().get("paymentMethods");
        @SuppressWarnings("unchecked")
        List<String> app = (List<String>) get("/api/payments/methods", trainer).getBody().get("methods");
        assertThat(methods).isEqualTo(app).contains("TRANSFER").doesNotContain("CASH");
        assertThat(res.getBody()).doesNotContainKey("gatewayMode");

        assertThat(get("/api/trainer/availability", trainer).getBody())
                .containsEntry("openSpots", null).containsEntry("setTo", null).containsEntry("acceptedSince", 0)
                .containsEntry("setAt", null);
    }

    @Test
    void everyRequestAcceptedAfterwardsTakesASpot_andTheCountNeverGoesBelowZero() {
        // Accepted earlier (before the number was set): doesn't count.
        Long before = completedLead("antes@mail.com", false);
        approve(before, trainer);
        jdbc.update("UPDATE leads SET decided_at = ? WHERE id = ?", java.sql.Timestamp.from(Instant.now().minusSeconds(60)), before);

        ResponseEntity<Map<String, Object>> set = put("/api/trainer/availability", Map.of("openSpots", 2), trainer);
        assertThat(set.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(set.getBody()).containsEntry("openSpots", 2).containsEntry("setTo", 2).containsEntry("acceptedSince", 0);
        assertThat(set.getBody().get("setAt")).isNotNull();
        assertThat(openSpots()).isEqualTo(2);

        approve(completedLead("uno@mail.com", false), trainer);
        assertThat(openSpots()).isEqualTo(1);
        approve(completedLead("dos@mail.com", false), trainer);
        approve(completedLead("tres@mail.com", false), trainer);
        assertThat(openSpots()).isZero();
        assertThat(get("/api/trainer/availability", trainer).getBody())
                .containsEntry("openSpots", 0).containsEntry("setTo", 2).containsEntry("acceptedSince", 3);

        // Rejected or still pending requests don't take a spot; setting it again starts from the new number.
        completedLead("pendiente@mail.com", false);
        assertThat(put("/api/trainer/availability", Map.of("openSpots", 5), trainer).getBody())
                .containsEntry("openSpots", 5).containsEntry("acceptedSince", 0);
        assertThat(openSpots()).isEqualTo(5);

        // null hides the count again.
        Map<String, Object> clear = new HashMap<>();
        clear.put("openSpots", null);
        assertThat(put("/api/trainer/availability", clear, trainer).getBody()).containsEntry("openSpots", null);
        assertThat(get("/api/public/availability", null).getBody()).containsEntry("openSpots", null);
        assertThat(count("SELECT COUNT(*) FROM app_settings WHERE setting_key LIKE 'landing.spots.%'")).isZero();
    }

    @Test
    void aNumberSetLastMonth_isNotShown() {
        put("/api/trainer/availability", Map.of("openSpots", 4), trainer);
        assertThat(openSpots()).isEqualTo(4);

        jdbc.update("UPDATE app_settings SET setting_value = ? WHERE setting_key = 'landing.spots.set-at'",
                Instant.now().minus(40, ChronoUnit.DAYS).toString());
        assertThat(get("/api/public/availability", null).getBody()).containsEntry("openSpots", null);
        assertThat(get("/api/trainer/availability", trainer).getBody())
                .containsEntry("openSpots", null).containsEntry("setTo", null);
    }

    @Test
    void sharedWithTheTestSpace_readOnlyForTheTestTrainer_andItsAcceptancesDontCount() {
        String test = testTrainer();
        put("/api/trainer/availability", Map.of("openSpots", 3), trainer);

        ResponseEntity<Map<String, Object>> changed = put("/api/trainer/availability", Map.of("openSpots", 9), test);
        assertThat(changed.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) changed.getBody().get("message")).contains("cuenta de pruebas");
        assertThat(get("/api/trainer/availability", test).getBody()).containsEntry("openSpots", 3);

        // A test request accepted by the test trainer doesn't take a real spot.
        approve(completedLead("prueba@mail.com", true), test);
        assertThat(count("SELECT COUNT(*) FROM leads WHERE email = 'prueba@mail.com' AND status = 'ACCEPTED'")).isEqualTo(1);
        assertThat(openSpots()).isEqualTo(3);
        assertThat(get("/api/trainer/availability", test).getBody()).containsEntry("openSpots", 3).containsEntry("acceptedSince", 0);
    }

    @Test
    void onlyTheTrainerSetsIt_between0And99() {
        assertThat(put("/api/trainer/availability", Map.of("openSpots", 100), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(put("/api/trainer/availability", Map.of("openSpots", -1), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(put("/api/trainer/availability", Map.of("openSpots", 0), trainer).getBody()).containsEntry("openSpots", 0);
        assertThat(openSpots()).isZero();

        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(put("/api/trainer/availability", Map.of("openSpots", 7), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/trainer/availability", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(put("/api/trainer/availability", Map.of("openSpots", 7), null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(get("/api/trainer/availability", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(openSpots()).isZero();
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private Integer openSpots() {
        Object v = get("/api/public/availability", null).getBody().get("openSpots");
        return v == null ? null : ((Number) v).intValue();
    }

    /** A website request whose questionnaire is answered (the trainer can accept it). */
    private Long completedLead(String email, boolean sandbox) {
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, consent_at, created_at, updated_at, sandbox) "
                        + "VALUES (?, ?, ?, ?, 'QUESTIONNAIRE_COMPLETED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)",
                "Web", "Cliente", email, "Ponerme en forma", sandbox);
        return jdbc.queryForObject("SELECT id FROM leads WHERE email = ?", Long.class, email);
    }

    private void approve(Long leadId, String token) {
        ResponseEntity<Map<String, Object>> res = post("/api/leads/" + leadId + "/approve", Map.of("planId", planId("Básica")), token);
        assertThat(res.getStatusCode()).as("approve %s: %s", leadId, res.getBody()).isEqualTo(HttpStatus.OK);
    }

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }
}
