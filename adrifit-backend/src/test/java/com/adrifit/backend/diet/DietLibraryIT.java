package com.adrifit.backend.diet;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Trainer's diet library (GET /api/trainer/diets): who follows each diet, the first 3 and how many. */
class DietLibraryIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void library_saysHowManyClientsFollowEachDiet_andTheFirstThree_newestFirst() {
        Long definicion = diet("Definición 1.950 kcal", trainer);
        Long volumen = diet("Volumen", trainer);
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        Long ana = client("ana", "Ana", "Pérez");
        Long david = client("david", "David", "Sanz");
        assign(laura, definicion);
        assign(carlos, definicion);
        assign(ana, definicion);
        assign(david, definicion);
        // David moves on to "Volumen": he no longer follows the first one.
        assign(david, volumen);
        at(laura, "2026-10-01T10:00:00Z");
        at(carlos, "2026-10-08T10:00:00Z");
        at(ana, "2026-09-20T10:00:00Z");

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/trainer/diets", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> def = byId(response.getBody(), definicion);
        assertThat(def).containsEntry("assignedCount", 3);
        assertThat(clients(def)).containsExactly(
                Map.of("clientId", carlos.intValue(), "initials", "CR"),
                Map.of("clientId", laura.intValue(), "initials", "LM"),
                Map.of("clientId", ana.intValue(), "initials", "AP"));
        assertThat(byId(response.getBody(), volumen)).containsEntry("assignedCount", 1);
        assertThat(clients(byId(response.getBody(), volumen))).containsExactly(Map.of("clientId", david.intValue(), "initials", "DS"));

        // A diet nobody follows: zero and an empty list.
        Long nueva = diet("Mantenimiento", trainer);
        Map<String, Object> empty = byId(getList("/api/trainer/diets", trainer).getBody(), nueva);
        assertThat(empty).containsEntry("assignedCount", 0);
        assertThat(clients(empty)).isEmpty();
    }

    @Test
    void testSpace_eachTrainerCountsOnlyHisDietsAndClients() {
        String test = testTrainer();
        Long real = diet("Real", trainer);
        Long prueba = diet("Prueba", test);
        Long laura = client("laura", "Laura", "Martín");
        Long testClient = createClient(test, "prueba", "prueba@mail.com", "secret123");
        assign(laura, real);
        assertThat(post("/api/clients/" + testClient + "/diets/assign", Map.of("dietId", prueba), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        // An old assignment that crossed spaces (before the space checks) is never counted.
        jdbc.update("INSERT INTO client_diets (client_id, diet_id, start_date, assigned_at, active) "
                + "VALUES (?, ?, CURRENT_DATE, CURRENT_TIMESTAMP, TRUE)", testClient, real);

        List<Map<String, Object>> realLibrary = getList("/api/trainer/diets", trainer).getBody();
        assertThat(realLibrary).extracting(d -> ((Number) d.get("id")).longValue()).containsExactly(real);
        assertThat(realLibrary.get(0)).containsEntry("assignedCount", 1);
        assertThat(clients(realLibrary.get(0))).extracting(c -> ((Number) c.get("clientId")).longValue()).containsExactly(laura);

        List<Map<String, Object>> testLibrary = getList("/api/trainer/diets", test).getBody();
        assertThat(testLibrary).extracting(d -> ((Number) d.get("id")).longValue()).containsExactly(prueba);
        assertThat(testLibrary.get(0)).containsEntry("assignedCount", 1);
        assertThat(clients(testLibrary.get(0))).extracting(c -> ((Number) c.get("clientId")).longValue()).containsExactly(testClient);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }

    private Long client(String username, String firstName, String lastName) {
        Long id = createClient(trainer, username, username + "@mail.com", "secret123");
        jdbc.update("UPDATE clients SET first_name = ?, last_name = ? WHERE id = ?", firstName, lastName, id);
        return id;
    }

    private void assign(Long clientId, Long dietId) {
        assertThat(post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    /** Fixes the date of the client's active diet, so the order does not depend on the clock resolution. */
    private void at(Long clientId, String instant) {
        jdbc.update("UPDATE client_diets SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse(instant)), clientId);
    }

    private Long diet(String name, String token) {
        ResponseEntity<Map<String, Object>> created = post("/api/trainer/diets", Map.of("name", name), token);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(created);
    }

    private static Map<String, Object> byId(List<Map<String, Object>> rows, Long id) {
        return rows.stream().filter(r -> ((Number) r.get("id")).longValue() == id).findFirst()
                .orElseThrow(() -> new AssertionError("Diet " + id + " not listed"));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> clients(Map<String, Object> card) {
        return (List<Map<String, Object>>) card.get("assignedClients");
    }
}
