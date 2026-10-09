package com.adrifit.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/**
 * Trainer's review panel of the blood tests (screen 27): the internal note is saved on its own
 * (PATCH /api/analyses/{id}/note) without marking the analysis as reviewed, and the lists say whose
 * analysis it is and the client's active plan.
 */
class AnalysisReviewPanelIT extends AbstractIntegrationTest {

    private static final String NOTE = "Ferritina 14 (en julio 18): que lo vea su médico";
    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;
    private String client;
    private Long clientId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "laura", "laura@mail.com", "laura12345");
        jdbc.update("UPDATE clients SET first_name = 'Laura', last_name = 'Martín' WHERE id = ?", clientId);
        client = login("laura", "laura12345");
    }

    @Test
    void noteAlone_keepsTheAnalysisPending() {
        Long id = upload(client, "Análisis de sangre completo");

        ResponseEntity<Map<String, Object>> saved = patch("/api/analyses/" + id + "/note", Map.of("trainerInternalNote", "  " + NOTE + "\n"), trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(saved.getBody())
                .containsEntry("trainerInternalNote", NOTE)
                .containsEntry("status", "UPLOADED")
                .containsEntry("reviewedAt", null)
                .containsEntry("clientName", "Laura Martín");

        // Still pending: in the count, in the pending list and in the database.
        assertThat(rest.exchange("/api/analyses/pending-count", HttpMethod.GET, auth(trainer), Long.class).getBody()).isEqualTo(1L);
        List<Map<String, Object>> pending = getList("/api/analyses?status=UPLOADED", trainer).getBody();
        assertThat(pending).hasSize(1);
        assertThat(pending.get(0)).containsEntry("trainerInternalNote", NOTE);
        assertThat(jdbc.queryForMap("SELECT status, reviewed_at, reviewed_by_user_id FROM client_analyses WHERE id = ?", id))
                .containsEntry("status", "UPLOADED").containsEntry("reviewed_at", null).containsEntry("reviewed_by_user_id", null);

        // The client never sees it.
        ResponseEntity<String> mine = rest.exchange("/api/client/analyses/" + id, HttpMethod.GET, auth(client), String.class);
        assertThat(mine.getBody()).doesNotContain("trainerInternalNote").doesNotContain("Ferritina");

        // An empty note removes it.
        ResponseEntity<Map<String, Object>> cleared = patch("/api/analyses/" + id + "/note", Map.of("trainerInternalNote", "   "), trainer);
        assertThat(cleared.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(cleared.getBody()).doesNotContainKey("trainerInternalNote");
        assertThat(jdbc.queryForObject("SELECT trainer_internal_note FROM client_analyses WHERE id = ?", String.class, id)).isNull();
    }

    @Test
    void noteOnAReviewedAnalysis_keepsItReviewedWithItsDate() {
        Long id = upload(client, "Perfil hormonal");
        ResponseEntity<Map<String, Object>> reviewed = patch("/api/analyses/" + id + "/review", Map.of("trainerInternalNote", "Todo en rango"), trainer);
        assertThat(reviewed.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(reviewed.getBody()).containsEntry("clientName", "Laura Martín");
        // As stored (the database keeps microseconds; the review response has the clock's nanoseconds).
        Object reviewedAt = get("/api/analyses/" + id, trainer).getBody().get("reviewedAt");
        assertThat(reviewedAt).isNotNull();

        ResponseEntity<Map<String, Object>> saved = patch("/api/analyses/" + id + "/note", Map.of("trainerInternalNote", NOTE), trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(saved.getBody())
                .containsEntry("status", "REVIEWED")
                .containsEntry("reviewedAt", reviewedAt)
                .containsEntry("trainerInternalNote", NOTE);
    }

    @Test
    void tooLongNote_isRejectedAndNothingChanges() {
        Long id = upload(client, "Analítica anual");
        String tooLong = "x".repeat(2001);

        ResponseEntity<Map<String, Object>> note = patch("/api/analyses/" + id + "/note", Map.of("trainerInternalNote", tooLong), trainer);
        assertThat(note.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(String.valueOf(note.getBody())).contains("2000 caracteres");
        ResponseEntity<Map<String, Object>> review = patch("/api/analyses/" + id + "/review", Map.of("trainerInternalNote", tooLong), trainer);
        assertThat(review.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        assertThat(jdbc.queryForMap("SELECT status, trainer_internal_note FROM client_analyses WHERE id = ?", id))
                .containsEntry("status", "UPLOADED").containsEntry("trainer_internal_note", null);
        // 2000 characters are fine.
        assertThat(patch("/api/analyses/" + id + "/note", Map.of("trainerInternalNote", "x".repeat(2000)), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    @Test
    void note_onlyByTheTrainerOfTheSameSpace() {
        Long id = upload(client, "Vitamina D y tiroides");

        // The client cannot write it.
        assertThat(rest.exchange("/api/analyses/" + id + "/note", HttpMethod.PATCH, entity(Map.of("trainerInternalNote", "yo"), client), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);

        // The trainer of the test space does not find it.
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        assertThat(rest.exchange("/api/analyses/" + id + "/note", HttpMethod.PATCH, entity(Map.of("trainerInternalNote", "Desde pruebas"), test), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(getList("/api/analyses", test).getBody()).isEmpty();

        assertThat(jdbc.queryForObject("SELECT trainer_internal_note FROM client_analyses WHERE id = ?", String.class, id)).isNull();
    }

    @Test
    void lists_sayWhoseAnalysisItIsAndTheirActivePlan() {
        Long otherId = createClient(trainer, "carlos", "carlos@mail.com", "carlos12345", "Básica");
        jdbc.update("UPDATE clients SET first_name = 'Carlos', last_name = 'Ruiz' WHERE id = ?", otherId);
        String carlos = login("carlos", "carlos12345");
        Long lauras = upload(client, "Análisis de sangre");
        Long carloss = upload(carlos, "Prueba de esfuerzo");
        Long lauras2 = upload(client, "Análisis de sangre completo");

        Map<Long, Map<String, Object>> all = byId(getList("/api/analyses", trainer).getBody());
        assertThat(all).containsOnlyKeys(lauras, carloss, lauras2);
        assertThat(all.get(lauras)).containsEntry("clientName", "Laura Martín").containsEntry("clientPlanName", "Premium");
        assertThat(all.get(lauras2)).containsEntry("clientName", "Laura Martín").containsEntry("clientPlanName", "Premium");
        assertThat(all.get(carloss)).containsEntry("clientName", "Carlos Ruiz").containsEntry("clientPlanName", "Básica");

        // Same on the client's own list and the detail.
        List<Map<String, Object>> laurasList = getList("/api/clients/" + clientId + "/analyses", trainer).getBody();
        assertThat(laurasList).hasSize(2).allSatisfy(a -> assertThat(a)
                .containsEntry("clientName", "Laura Martín").containsEntry("clientPlanName", "Premium"));
        assertThat(get("/api/analyses/" + carloss, trainer).getBody()).containsEntry("clientPlanName", "Básica");

        // Without an active plan: the name is still there, the plan is left out.
        jdbc.update("UPDATE subscriptions SET active = FALSE WHERE client_id = ?", otherId);
        Map<String, Object> noPlan = byId(getList("/api/analyses", trainer).getBody()).get(carloss);
        assertThat(noPlan).containsEntry("clientName", "Carlos Ruiz").doesNotContainKey("clientPlanName");

        // The client's own responses never carry the plan key.
        ResponseEntity<String> mine = rest.exchange("/api/client/analyses", HttpMethod.GET, auth(client), String.class);
        assertThat(mine.getBody()).doesNotContain("clientPlanName");
    }

    private static Map<Long, Map<String, Object>> byId(List<Map<String, Object>> list) {
        return list.stream().collect(java.util.stream.Collectors.toMap(a -> ((Number) a.get("id")).longValue(), a -> a));
    }

    private Long upload(String token, String title) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.APPLICATION_PDF);
        body.add("file", new HttpEntity<>(new ByteArrayResource("%PDF-1.4 analitica".getBytes(StandardCharsets.ISO_8859_1)) {
            @Override
            public String getFilename() {
                return "analitica.pdf";
            }
        }, part));
        body.add("title", title);
        body.add("analysisDate", "2026-09-01");
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        ResponseEntity<Map<String, Object>> response = rest.exchange("/api/client/analyses", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(response);
    }
}
