package com.adrifit.backend.diet;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Trainer's diet detail: who follows the diet now (GET /api/trainer/diets/{id}/clients), the active diet of
 * every client for the assign picker (GET /api/trainer/diets/active-assignments) and the PDF of a diet
 * without a client (GET /api/trainer/diets/{id}/pdf).
 */
class DietDetailIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    // ── GET /api/trainer/diets/{id}/clients ────────────────────────────────

    @Test
    void activeClients_onlyTheClientsWithTheDietActive_newestFirst_withTheStartDate() {
        Long definicion = diet("Definición 1.950 kcal", trainer);
        Long volumen = diet("Volumen", trainer);
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        Long david = client("david", "David", "Sanz");
        Long ana = client("ana", "Ana", "Pérez");

        assign(carlos, definicion, "2026-09-28", null);
        assign(david, definicion, null, null);
        assign(laura, definicion, "2026-09-14", "Pésate en ayunas el lunes");
        assign(ana, volumen, null, null);
        // David moves on to another diet: he no longer follows this one.
        assign(david, volumen, null, null);
        // Fix the dates so the order does not depend on the clock resolution.
        jdbc.update("UPDATE client_diets SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse("2026-09-27T10:00:00Z")), carlos);
        jdbc.update("UPDATE client_diets SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse("2026-10-09T08:30:00Z")), laura);

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/trainer/diets/" + definicion + "/clients", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> rows = response.getBody();
        assertThat(rows).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura, carlos);
        assertThat(rows.get(0)).containsEntry("firstName", "Laura").containsEntry("lastName", "Martín")
                .containsEntry("startDate", "2026-09-14");
        assertThat(Instant.parse((String) rows.get(0).get("assignedAt"))).isEqualTo(Instant.parse("2026-10-09T08:30:00Z"));
        assertThat(rows.get(1)).containsEntry("firstName", "Carlos").containsEntry("startDate", "2026-09-28");
        assertThat(rows.get(0)).containsOnlyKeys("clientId", "firstName", "lastName", "startDate", "assignedAt");

        assertThat(getList("/api/trainer/diets/" + volumen + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactlyInAnyOrder(ana, david);
    }

    @Test
    void activeClients_dietWithoutClients_givesAnEmptyList() {
        Long definicion = diet("Definición", trainer);
        Long other = diet("Otra", trainer);
        Long laura = client("laura", "Laura", "Martín");
        assign(laura, definicion, null, null);
        assign(laura, other, null, null);

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/trainer/diets/" + definicion + "/clients", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isEmpty();
    }

    @Test
    void unknownDiet_isNotFound_andClientsCannotAskForAnyOfIt() {
        Long definicion = diet("Definición", trainer);
        Long laura = client("laura", "Laura", "Martín");
        assign(laura, definicion, null, null);
        String lauraToken = login("laura", "secret123");

        assertThat(get("/api/trainer/diets/999999/clients", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(pdf("/api/trainer/diets/999999/pdf", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        for (String url : List.of("/api/trainer/diets/" + definicion + "/clients", "/api/trainer/diets/active-assignments",
                "/api/trainer/diets/" + definicion + "/pdf")) {
            assertThat(pdf(url, lauraToken).getStatusCode()).as(url).isEqualTo(HttpStatus.FORBIDDEN);
            assertThat(pdf(url, null).getStatusCode()).as(url).isEqualTo(HttpStatus.UNAUTHORIZED);
        }
    }

    // ── GET /api/trainer/diets/active-assignments ──────────────────────────

    @Test
    void activeAssignments_theActiveDietOfEveryClient_onlyTheActiveOnes() {
        Long definicion = diet("Definición", trainer);
        Long volumen = diet("Volumen", trainer);
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        Long marta = client("marta", "Marta", "Gil");
        assign(laura, definicion, "2026-09-14", null);
        assign(carlos, definicion, null, null);
        assign(carlos, volumen, "2026-10-12", null);

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/trainer/diets/active-assignments", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<Long, Map<String, Object>> byClient = new HashMap<>();
        response.getBody().forEach(r -> byClient.put(((Number) r.get("clientId")).longValue(), r));
        // Marta has no diet: she is not listed. Carlos only with the diet he follows now.
        assertThat(byClient).containsOnlyKeys(laura, carlos);
        assertThat(response.getBody()).hasSize(2);
        assertThat(((Number) byClient.get(laura).get("dietId")).longValue()).isEqualTo(definicion);
        assertThat(byClient.get(laura)).containsEntry("dietName", "Definición").containsEntry("startDate", "2026-09-14")
                .containsOnlyKeys("clientId", "dietId", "dietName", "startDate");
        assertThat(((Number) byClient.get(carlos).get("dietId")).longValue()).isEqualTo(volumen);
        assertThat(byClient.get(carlos)).containsEntry("dietName", "Volumen").containsEntry("startDate", "2026-10-12");
        assertThat(byClient).doesNotContainKey(marta);
    }

    // ── Test space ─────────────────────────────────────────────────────────

    @Test
    void testSpace_eachTrainerOnlySeesHisDietsAndClients() throws IOException {
        String test = testTrainer();
        Long realDiet = diet("Real", trainer);
        Long testDiet = diet("Prueba", test);
        Long laura = client("laura", "Laura", "Martín");
        Long prueba = createClient(test, "prueba", "prueba@mail.com", "secret123");
        assign(laura, realDiet, null, null);
        assertThat(post("/api/clients/" + prueba + "/diets/assign", Map.of("dietId", testDiet), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);

        // Each one only reaches his own diet by id.
        assertThat(get("/api/trainer/diets/" + realDiet + "/clients", test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/trainer/diets/" + testDiet + "/clients", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(pdf("/api/trainer/diets/" + realDiet + "/pdf", test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(pdf("/api/trainer/diets/" + testDiet + "/pdf", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(getList("/api/trainer/diets/" + testDiet + "/clients", test).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(prueba);
        assertThat(getList("/api/trainer/diets/" + realDiet + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);
        assertThat(pdf("/api/trainer/diets/" + testDiet + "/pdf", test).getStatusCode()).isEqualTo(HttpStatus.OK);

        // The picker of each one only has his own clients.
        assertThat(getList("/api/trainer/diets/active-assignments", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);
        assertThat(getList("/api/trainer/diets/active-assignments", test).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(prueba);

        // An old assignment that crossed spaces (before the space checks) is never listed.
        jdbc.update("UPDATE client_diets SET active = FALSE WHERE client_id = ?", prueba);
        jdbc.update("INSERT INTO client_diets (client_id, diet_id, assigned_at, active, created_at, updated_at) "
                + "VALUES (?, ?, CURRENT_TIMESTAMP, TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", prueba, realDiet);
        assertThat(getList("/api/trainer/diets/" + realDiet + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);
        assertThat(getList("/api/trainer/diets/active-assignments", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);
        assertThat(getList("/api/trainer/diets/active-assignments", test).getBody()).isEmpty();
    }

    // ── GET /api/trainer/diets/{id}/pdf ────────────────────────────────────

    @Test
    void pdf_ofADietWithoutClients_hasTheDietButNoClientData() throws IOException {
        Map<String, Object> oats = new HashMap<>(Map.of("foodName", "Copos de avena integral", "brand", "Hacendado",
                "supermarket", "Mercadona", "quantity", 60, "unit", "g", "calories", 224));
        oats.put("alternatives", List.of(Map.of("alternativeName", "Pan integral de centeno", "quantity", 70, "unit", "g",
                "calories", 172)));
        Map<String, Object> body = Map.of("name", "Definición 1.950 kcal", "objective", "Pérdida de grasa",
                "description", "Déficit moderado con 2 días tipo.",
                "days", List.of(Map.of("name", "Entreno", "dayNumber", 1, "meals",
                        List.of(Map.of("name", "Desayuno", "time", "08:00", "foods", List.of(oats))))));
        Long dietId = id(post("/api/trainer/diets", body, trainer));

        ResponseEntity<byte[]> response = pdf("/api/trainer/diets/" + dietId + "/pdf", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getHeaders().getContentType()).hasToString("application/pdf");
        assertThat(response.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION))
                .isEqualTo("attachment; filename=\"dieta-" + dietId + ".pdf\"");
        assertThat(new String(response.getBody(), 0, 4, StandardCharsets.ISO_8859_1)).isEqualTo("%PDF");
        String text = new PdfTextExtractor(new PdfReader(response.getBody())).getTextFromPage(1).replaceAll("[\\s\\u2002]+", " ");
        assertThat(text).contains("Definición 1.950 kcal").contains("PLAN DE NUTRICIÓN").contains("1 día")
                .contains("DESCRIPCIÓN Déficit moderado con 2 días tipo.").contains("OBJETIVO Pérdida de grasa")
                .contains("DÍA 1 Entreno").contains("08:00 Desayuno").contains("224 kcal")
                .contains("Copos de avena integral").doesNotContain("Hacendado").doesNotContain("Mercadona")
                .contains("o bien Pan integral de centeno70 g")
                .contains("Valores orientativos. Contiene información de Open Food Facts (ODbL).")
                .doesNotContain("Para ").doesNotContain("PERSONALIZADO");
    }

    @Test
    void pdf_ofAnInactiveDiet_isAlsoAvailable_andTheClientPdfIsUnchanged() throws IOException {
        Long dietId = diet("Mantenimiento", trainer);
        Long laura = client("laura", "Laura", "Martín");
        assign(laura, dietId, null, "Trae la báscula");
        assertThat(rest.exchange("/api/trainer/diets/" + dietId + "/status", HttpMethod.PATCH, auth(trainer), MAP)
                .getStatusCode()).isEqualTo(HttpStatus.OK);

        ResponseEntity<byte[]> own = pdf("/api/trainer/diets/" + dietId + "/pdf", trainer);
        assertThat(own.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(text(own.getBody())).contains("Mantenimiento").doesNotContain("Laura").doesNotContain("Trae la báscula");

        ResponseEntity<byte[]> client = pdf("/api/clients/" + laura + "/diets/active/pdf", trainer);
        assertThat(client.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(text(client.getBody())).contains("PLAN DE NUTRICIÓN PERSONALIZADO").contains("Para Laura Martín")
                .contains("NOTAS DE TU ENTRENADOR Trae la báscula");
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

    private void assign(Long clientId, Long dietId, String startDate, String notes) {
        Map<String, Object> body = new HashMap<>();
        body.put("dietId", dietId);
        if (startDate != null) body.put("startDate", startDate);
        if (notes != null) body.put("trainerNotes", notes);
        assertThat(post("/api/clients/" + clientId + "/diets/assign", body, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    private Long diet(String name, String token) {
        ResponseEntity<Map<String, Object>> created = post("/api/trainer/diets", Map.of("name", name), token);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(created);
    }

    private ResponseEntity<byte[]> pdf(String url, String token) {
        return rest.exchange(url, HttpMethod.GET, new HttpEntity<>(bearer(token)), byte[].class);
    }

    private static String text(byte[] pdf) throws IOException {
        return new PdfTextExtractor(new PdfReader(pdf)).getTextFromPage(1).replaceAll("[\\s\\u2002]+", " ");
    }
}
