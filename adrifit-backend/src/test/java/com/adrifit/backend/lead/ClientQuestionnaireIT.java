package com.adrifit.backend.lead;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Clients created by hand get the initial questionnaire too (it can't be skipped), the trainer sees it
 * in their file, and health questions are answered "No" or "Sí: …" instead of guessing from words.
 */
@SuppressWarnings("unchecked")
class ClientQuestionnaireIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void creatingAClient_requiresAQuestionnaire_whichIsEmailedAndNotListedAsARequest() {
        Map<String, Object> body = clientBody("marta@mail.com");
        body.remove("questionnaireTemplate");
        ResponseEntity<Map<String, Object>> without = post("/api/clients", body, trainer);
        assertThat(without.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(without.getBody().toString()).contains("Elige el cuestionario que le envías");
        body.put("questionnaireTemplate", "NO_EXISTE");
        assertThat(post("/api/clients", body, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(count("SELECT COUNT(*) FROM clients")).isZero();

        Long clientId = create("marta@mail.com");
        Map<String, Object> status = get("/api/clients/" + clientId + "/questionnaire/status", trainer).getBody();
        assertThat(status).containsEntry("state", "SENT").containsEntry("template", "BASICO");
        assertThat(lastSentEmail("marta@mail.com")).contains("/cuestionario/");
        // Not a request to decide: the list, the counters and "Hoy" leave it out.
        assertThat(getList("/api/leads", trainer).getBody()).isEmpty();
        assertThat(get("/api/leads/counts", trainer).getBody()).containsEntry("questionnaireSent", 0);
        assertThat(get("/api/dashboard/trainer", trainer).getBody().get("pendingLeads")).isEqualTo(0);
    }

    @Test
    void theClientAnswersIt_fromTheEmailOrTheApp_andTheTrainerSeesItInTheFile() {
        Long clientId = create("marta@mail.com");
        String client = login(username(clientId), "secret123");
        assertThat(get("/api/client/questionnaire/pending", client).getBody()).containsEntry("pending", true);

        // From the app: a fresh link (the emailed one stops working).
        String emailed = token(lastSentEmail("marta@mail.com"));
        String path = (String) post("/api/client/questionnaire/link", Map.of(), client).getBody().get("path");
        String token = path.substring("/cuestionario/".length());
        assertThat(token).isNotEqualTo(emailed);
        assertThat(get("/api/public/questionnaire/" + emailed, null).getBody()).containsEntry("state", "CLOSED");
        Map<String, Object> info = get("/api/public/questionnaire/" + token, null).getBody();
        assertThat(info).containsEntry("state", "OPEN").containsEntry("forClient", true);

        // "Sí" without saying which → refused.
        Map<String, Object> answers = answers(Map.of("objetivo", "Ganar fuerza", "alergias", "Sí", "enfermedades", "No", "lesiones", "No"));
        ResponseEntity<Map<String, Object>> vague = post("/api/public/questionnaire/" + token, answers, null);
        assertThat(vague.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) vague.getBody().get("message")).contains("Intolerancias o alergias").contains("indica cuál");

        assertThat(post("/api/public/questionnaire/" + token, answers(Map.of("objetivo", "Ganar fuerza",
                "alergias", "No", "enfermedades", "No", "lesiones", "Sí: rotura de menisco en 2023")), null)
                .getStatusCode().is2xxSuccessful()).isTrue();

        Map<String, Object> status = get("/api/clients/" + clientId + "/questionnaire/status", trainer).getBody();
        assertThat(status).containsEntry("state", "COMPLETED").containsEntry("healthFlag", true);
        Map<String, Object> view = get("/api/clients/" + clientId + "/questionnaire", trainer).getBody();
        assertThat(view).containsEntry("healthFlag", true);
        assertThat(view.toString()).contains("rotura de menisco");
        // Only the "Sí" answer is flagged, the "No" ones aren't.
        List<Map<String, Object>> flagged = ((List<Map<String, Object>>) view.get("sections")).stream()
                .flatMap(sec -> ((List<Map<String, Object>>) sec.get("items")).stream())
                .filter(i -> Boolean.TRUE.equals(i.get("health"))).toList();
        assertThat(flagged).extracting(i -> i.get("label")).containsExactly("¿Tienes algún historial de lesiones?");
        assertThat(get("/api/client/questionnaire/pending", client).getBody()).containsEntry("pending", false);
        assertThat(getList("/api/leads", trainer).getBody()).isEmpty();
    }

    @Test
    void answeringNoToEveryHealthQuestion_raisesNoFlag() {
        Long clientId = create("luis@mail.com");
        String token = token(lastSentEmail("luis@mail.com"));
        assertThat(post("/api/public/questionnaire/" + token, answers(Map.of("objetivo", "Perder grasa",
                "alergias", "No", "enfermedades", "No", "lesiones", "No")), null).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(get("/api/clients/" + clientId + "/questionnaire/status", trainer).getBody())
                .containsEntry("state", "COMPLETED").containsEntry("healthFlag", false);
    }

    @Test
    void theTrainerCanSendItAgainFromTheFile() {
        Long clientId = create("eva@mail.com");
        String first = token(lastSentEmail("eva@mail.com"));
        Map<String, Object> resent = post("/api/clients/" + clientId + "/questionnaire",
                Map.of("template", "PREMIUM_MUJER", "sex", "MUJER"), trainer).getBody();
        assertThat(resent).containsEntry("state", "SENT").containsEntry("template", "PREMIUM_MUJER");
        assertThat(get("/api/public/questionnaire/" + first, null).getBody()).containsEntry("state", "CLOSED");
        assertThat(count("SELECT COUNT(*) FROM leads WHERE client_id = ?", clientId)).isEqualTo(1);
        assertThat(post("/api/clients/" + clientId + "/questionnaire", Map.of("template", "OTRO"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private Long create(String email) {
        ResponseEntity<Map<String, Object>> created = post("/api/clients", clientBody(email), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long id = ((Number) ((Map<String, Object>) created.getBody().get("client")).get("id")).longValue();
        String username = (String) created.getBody().get("username");
        jdbc.update("UPDATE users SET password = ?, must_change_password = FALSE WHERE username = ?",
                passwordEncoder.encode("secret123"), username);
        return id;
    }

    private String username(Long clientId) {
        return jdbc.queryForObject("SELECT u.username FROM users u JOIN clients c ON c.user_id = u.id WHERE c.id = ?", String.class, clientId);
    }

    private Map<String, Object> clientBody(String email) {
        Map<String, Object> body = new HashMap<>();
        body.put("firstName", "Marta");
        body.put("lastName", "Prueba");
        body.put("phone", "600111222");
        body.put("birthDate", "1994-02-02");
        body.put("objective", "Ganar fuerza");
        body.put("email", email);
        body.put("planId", planId("Básica"));
        body.put("questionnaireTemplate", "BASICO");
        body.put("sex", "MUJER");
        return body;
    }

    private static Map<String, Object> answers(Map<String, String> given) {
        Map<String, Object> q = new HashMap<>();
        q.put("birthDate", "1994-02-02");
        q.put("sex", "MUJER");
        q.put("heightCm", 165);
        q.put("weightKg", 62);
        q.put("answers", new HashMap<>(given));
        q.put("healthConsent", true);
        return q;
    }

    private static String token(String html) {
        Matcher m = Pattern.compile("/cuestionario/([A-Za-z0-9_-]+)").matcher(html);
        assertThat(m.find()).as("questionnaire link").isTrue();
        return m.group(1);
    }
}
