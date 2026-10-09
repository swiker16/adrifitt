package com.adrifit.backend.client;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** PATCH /api/clients/{id}/target-weight: the client's target weight (header of the client's file, mockup 06). */
class ClientTargetWeightIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void trainerSetsChangesAndRemovesTheTargetWeight() {
        Long laura = createClient(trainer, "laura", "laura@mail.com", "secret123");
        assertThat(get("/api/clients/" + laura, trainer).getBody()).containsEntry("targetWeightKg", null);

        ResponseEntity<Map<String, Object>> set = patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 65), trainer);
        assertThat(set.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(((Number) set.getBody().get("targetWeightKg")).doubleValue()).isEqualTo(65.0);

        // One decimal, rounded.
        patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 64.26), trainer);
        Map<String, Object> client = get("/api/clients/" + laura, trainer).getBody();
        assertThat(((Number) client.get("targetWeightKg")).doubleValue()).isEqualTo(64.3);
        assertThat(((Number) jdbc.queryForObject("SELECT target_weight_kg FROM clients WHERE id = ?", Number.class, laura)).doubleValue())
                .isEqualTo(64.3);

        // Editing the client's data (PUT) keeps it.
        Map<String, Object> update = new HashMap<>();
        update.put("firstName", "Laura");
        update.put("lastName", "Martín");
        update.put("notes", "Lesión antigua de rodilla");
        assertThat(put("/api/clients/" + laura, update, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(((Number) get("/api/clients/" + laura, trainer).getBody().get("targetWeightKg")).doubleValue()).isEqualTo(64.3);

        // The client sees it in its own profile.
        String lauraToken = login("laura", "secret123");
        assertThat(((Number) get("/api/clients/me", lauraToken).getBody().get("targetWeightKg")).doubleValue()).isEqualTo(64.3);

        Map<String, Object> none = new HashMap<>();
        none.put("targetWeightKg", null);
        assertThat(patch("/api/clients/" + laura + "/target-weight", none, trainer).getBody()).containsEntry("targetWeightKg", null);
        assertThat(count("SELECT COUNT(*) FROM clients WHERE id = ? AND target_weight_kg IS NULL", laura)).isEqualTo(1);
    }

    @Test
    void outOfRangeValues_areRejected_andNothingChanges() {
        Long laura = createClient(trainer, "laura", "laura@mail.com", "secret123");
        patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 65), trainer);

        for (double wrong : new double[] {0, 19.9, 400.1, -5}) {
            ResponseEntity<Map<String, Object>> response =
                    patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", wrong), trainer);
            assertThat(response.getStatusCode()).as("%s kg", wrong).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(String.valueOf(response.getBody())).contains("entre 20 y 400 kg");
        }
        assertThat(((Number) get("/api/clients/" + laura, trainer).getBody().get("targetWeightKg")).doubleValue()).isEqualTo(65.0);
    }

    @Test
    void onlyTheTrainerOfTheSameSpace_canSetIt() {
        Long laura = createClient(trainer, "laura", "laura@mail.com", "secret123");
        String lauraToken = login("laura", "secret123");
        assertThat(patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 60), lauraToken).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 60), null).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(patch("/api/clients/999999/target-weight", Map.of("targetWeightKg", 60), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);

        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long prueba = createClient(test, "prueba", "prueba@mail.com", "secret123");

        // Neither trainer reaches the client of the other space.
        assertThat(patch("/api/clients/" + laura + "/target-weight", Map.of("targetWeightKg", 60), test).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(patch("/api/clients/" + prueba + "/target-weight", Map.of("targetWeightKg", 60), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM clients WHERE target_weight_kg IS NOT NULL")).isZero();

        assertThat(patch("/api/clients/" + prueba + "/target-weight", Map.of("targetWeightKg", 72.5), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        assertThat(((Number) get("/api/clients/" + prueba, test).getBody().get("targetWeightKg")).doubleValue()).isEqualTo(72.5);
    }
}
