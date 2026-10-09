package com.adrifit.backend.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;

/** Emails screen (mockup 26): variables per client, preview with the template and retrying failed e-mails. */
class EmailComposeIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void variables_areReplacedForEachClient() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", "Ana", "Premium");
        Long bea = client(trainer, "bea", "Bea", "Básica");

        ResponseEntity<List<Map<String, Object>>> sent = rest.exchange("/api/emails", HttpMethod.POST,
                entity(Map.of("clientIds", List.of(ana, bea), "subject", "¿Cómo vas, {nombre}?",
                        "body", "Hola {nombre}:\nTu plan {plan} sigue en pie. <b>Entra</b> en {enlace}"), trainer), LIST);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Map<String, Object> toAna = byClient(sent.getBody(), ana);
        Map<String, Object> toBea = byClient(sent.getBody(), bea);

        assertThat(toAna.get("subject")).isEqualTo("¿Cómo vas, Ana?");
        assertThat(toBea.get("subject")).isEqualTo("¿Cómo vas, Bea?");
        String anaHtml = (String) toAna.get("htmlBody");
        assertThat(anaHtml).contains("Hola Ana:", "Tu plan Premium sigue en pie", "&lt;b&gt;Entra&lt;/b&gt;",
                        "/login\"", "Abrir AdriFitt", "Recibes este email porque entrenas con Adri en AdriFitt.")
                .doesNotContain("{nombre}", "{plan}", "{enlace}", "Hola Ana,");
        assertThat((String) toBea.get("htmlBody")).contains("Hola Bea:", "Tu plan B&aacute;sica sigue en pie").doesNotContain("Ana");
        assertThat(lastSentEmail("bea@mail.com")).contains("Tu plan B&aacute;sica");

        // Without {nombre} the template still greets; without a subscription {plan} says "tu plan".
        jdbc.update("UPDATE subscriptions SET active = FALSE WHERE client_id = ?", bea);
        sent = rest.exchange("/api/emails", HttpMethod.POST,
                entity(Map.of("clientIds", List.of(bea), "subject", "Aviso", "body", "Revisa {plan}."), trainer), LIST);
        assertThat((String) sent.getBody().get(0).get("htmlBody")).contains("Hola Bea,", "Revisa tu plan.");
    }

    @Test
    void preview_returnsTheTemplateForOneClient_withoutStoringAnything() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", "Ana", "Premium");
        long stored = count("SELECT COUNT(*) FROM email_messages");
        assertThat(get("/api/emails/mode", trainer).getBody()).containsEntry("mode", "test");

        Map<String, Object> body = new HashMap<>();
        body.put("clientId", ana);
        body.put("subject", "Hola {nombre}");
        body.put("body", "Hola {nombre}: plan {plan}");
        ResponseEntity<Map<String, Object>> preview = post("/api/emails/preview", body, trainer);
        assertThat(preview.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(preview.getBody()).containsEntry("toAddress", "ana@mail.com").containsEntry("toName", "Ana User")
                .containsEntry("subject", "Hola Ana");
        assertThat((String) preview.getBody().get("htmlBody")).contains("Hola Ana: plan Premium", "Abrir AdriFitt");
        assertThat(count("SELECT COUNT(*) FROM email_messages")).isEqualTo(stored);

        // Still empty while writing: the template alone.
        assertThat(post("/api/emails/preview", Map.of("clientId", ana), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(post("/api/emails/preview", Map.of("subject", "x"), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(post("/api/emails/preview", Map.of("clientId", 999999), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        // A client of the test space is not found from the real one (and the other way round), in the preview and the send.
        String test = testTrainer();
        Long testClient = createClient(test, "prueba", "prueba@mail.com", "secret123");
        assertThat(post("/api/emails/preview", Map.of("clientId", testClient), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/emails/preview", Map.of("clientId", ana), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/emails/preview", Map.of("clientId", testClient), test).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.POST, "/api/emails",
                Map.of("clientIds", List.of(testClient), "subject", "a", "body", "b"), trainer)).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void retry_sendsAFailedEmailAgain() {
        String trainer = trainerToken();
        Long ana = client(trainer, "ana", "Ana", "Premium");
        Long failed = failedEmail(ana, "Tu cuota está pendiente", "<p>Paga cuando puedas</p>");
        sentEmails.clear();

        ResponseEntity<Map<String, Object>> retried = post("/api/emails/" + failed + "/retry", null, trainer);
        assertThat(retried.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(jdbc.queryForMap("SELECT status, error_message, sent_at FROM email_messages WHERE id = ?", failed))
                .containsEntry("status", "TEST_CAPTURED").containsEntry("error_message", null)
                .satisfies(row -> assertThat(row.get("sent_at")).isNotNull());
        assertThat(lastSentEmail("ana@mail.com")).isEqualTo("<p>Paga cuando puedas</p>");

        // Only the failed ones.
        assertThat(post("/api/emails/" + failed + "/retry", null, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        // The stored copy hides the personal link: it can't go out like that.
        Long withLink = failedEmail(ana, "Activa tu cuenta", "<p>Activar: [enlace oculto]</p>");
        assertThat(post("/api/emails/" + withLink + "/retry", null, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE id = ? AND status = 'FAILED'", withLink)).isEqualTo(1);
        // Another space: not found.
        assertThat(post("/api/emails/" + withLink + "/retry", null, testTrainer()).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/emails/999999/retry", null, trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    private Long client(String trainer, String username, String firstName, String plan) {
        Long id = createClient(trainer, username, username + "@mail.com", "secret123", plan);
        jdbc.update("UPDATE clients SET first_name = ? WHERE id = ?", firstName, id);
        return id;
    }

    private Long failedEmail(Long clientId, String subject, String html) {
        jdbc.update("INSERT INTO email_messages (client_id, to_address, to_name, subject, html_body, type, status, mode, "
                        + "error_message, created_at, sandbox) VALUES (?, 'ana@mail.com', 'Ana User', ?, ?, 'CUSTOM', 'FAILED', 'smtp', "
                        + "'Connection refused', CURRENT_TIMESTAMP, FALSE)", clientId, subject, html);
        return count("SELECT MAX(id) FROM email_messages");
    }

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }

    private HttpStatusCode status(HttpMethod method, String url, Object body, String token) {
        return rest.exchange(url, method, entity(body, token), String.class).getStatusCode();
    }

    private static Map<String, Object> byClient(List<Map<String, Object>> emails, Long clientId) {
        return emails.stream().filter(e -> ((Number) e.get("clientId")).longValue() == clientId).findFirst().orElseThrow();
    }
}
