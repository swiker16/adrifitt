package com.adrifit.backend.privacy;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** GDPR: legal info, policy acceptance, minimum age, data export, erasure request, full erasure, retention. */
class PrivacyIT extends AbstractIntegrationTest {

    @Autowired
    private RetentionService retention;

    @Autowired
    private ObjectMapper json;

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void legalInfoIsPublic_andSaysWhenTheControllerIsMissing() {
        Map<String, Object> info = get("/api/public/legal", null).getBody();
        assertThat(info).containsEntry("configured", false).containsEntry("privacyVersion", "2026-11")
                .containsEntry("minimumAge", 18).containsEntry("leadsRetentionMonths", 12);
        assertThat((String) info.get("hostingProvider")).contains("Amazon Web Services");
    }

    @Test
    void clientsAcceptThePolicyAndTheHealthConsentOnce() {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");
        assertThat(get("/api/auth/me", client).getBody()).containsEntry("privacyAccepted", false);
        // The trainer is the controller: nothing to accept.
        assertThat(get("/api/auth/me", trainer).getBody()).containsEntry("privacyAccepted", true);

        assertThat(post("/api/privacy/me/accept", Map.of("acceptPrivacy", true, "healthConsent", false), client)
                .getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        ResponseEntity<Map<String, Object>> accepted = post("/api/privacy/me/accept",
                Map.of("acceptPrivacy", true, "healthConsent", true), client);
        assertThat(accepted.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(accepted.getBody()).containsEntry("accepted", true).containsEntry("acceptedVersion", "2026-11");
        assertThat(get("/api/auth/me", client).getBody()).containsEntry("privacyAccepted", true);
        assertThat(count("SELECT COUNT(*) FROM users u JOIN clients c ON c.user_id = u.id WHERE c.id = ? "
                + "AND u.privacy_accepted_at IS NOT NULL AND u.health_consent_at IS NOT NULL", clientId)).isEqualTo(1);

        // A new version of the policy asks again.
        jdbc.update("UPDATE users SET privacy_version = '2020-01' WHERE username = 'ana'");
        assertThat(get("/api/auth/me", client).getBody()).containsEntry("privacyAccepted", false);
        // Only clients.
        assertThat(post("/api/privacy/me/accept", Map.of("acceptPrivacy", true, "healthConsent", true), trainer)
                .getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void contactRequestsRecordThePolicyVersion() {
        Map<String, Object> body = new HashMap<>();
        body.put("firstName", "Lucía");
        body.put("lastName", "Prueba");
        body.put("email", "lucia@mail.com");
        body.put("objective", "Quiero ponerme en forma");
        body.put("consent", true);
        body.put("sex", "MUJER");
        assertThat(post("/api/public/leads", body, null).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(jdbc.queryForObject("SELECT privacy_version FROM leads WHERE email = 'lucia@mail.com'", String.class))
                .isEqualTo("2026-11");
    }

    @Test
    void minorsCantSendTheQuestionnaire() {
        createClient(trainer, "teen", "teen@mail.com", "secret123");
        String token = token(lastSentEmail("teen@mail.com"));
        Map<String, Object> answers = answers(LocalDate.now().minusYears(16).toString());
        ResponseEntity<Map<String, Object>> refused = post("/api/public/questionnaire/" + token, answers, null);
        assertThat(refused.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) refused.getBody().get("message")).contains("al menos 18 años");

        assertThat(post("/api/public/questionnaire/" + token, answers(LocalDate.now().minusYears(18).toString()), null)
                .getStatusCode().is2xxSuccessful()).isTrue();
    }

    @Test
    void theClientDownloadsAllHisData() throws IOException {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");
        assertThat(post("/api/public/questionnaire/" + token(lastSentEmail("ana@mail.com")), answers("1990-01-01"), null)
                .getStatusCode().is2xxSuccessful()).isTrue();
        ResponseEntity<Map<String, Object>> report = submitReport(client, 70.5, "Buena semana", 4);
        assertThat(report.getStatusCode().is2xxSuccessful()).as(String.valueOf(report.getBody())).isTrue();

        Long userId = count("SELECT user_id FROM clients WHERE id = ?", clientId);
        Timestamp now = Timestamp.from(Instant.now());
        jdbc.update("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, created_at) "
                + "VALUES (?, 'https://push.example/x', 'secret-key', 'secret-auth', 'Firefox', ?)", userId, now);
        jdbc.update("INSERT INTO email_messages (to_address, subject, html_body, type, status, mode, created_at, sandbox) "
                + "VALUES ('ana@mail.com', 'Hemos recibido tu solicitud', '<p>x</p>', 'LEAD_RECEIVED', 'SENT', 'test', ?, FALSE)", now);

        ResponseEntity<byte[]> zip = rest.exchange("/api/privacy/me/export", HttpMethod.GET, auth(client), byte[].class);
        assertThat(zip.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(zip.getHeaders().getContentDisposition().getFilename()).startsWith("mis-datos-adrifitt-");

        Map<String, byte[]> entries = unzip(zip.getBody());
        assertThat(entries).containsKeys("datos.json", "LEEME.txt");
        assertThat(entries.keySet().stream().filter(n -> n.startsWith("archivos/progress_photos/"))).hasSize(4);
        JsonNode data = json.readTree(entries.get("datos.json"));
        assertThat(data.at("/cliente/id").asLong()).isEqualTo(clientId);
        assertThat(data.at("/usuario/email").asText()).isEqualTo("ana@mail.com");
        assertThat(data.at("/usuario").has("password")).isFalse();
        assertThat(data.at("/tablas/weekly_reports/0/comments").asText()).isEqualTo("Buena semana");
        assertThat(data.at("/tablas/subscriptions")).hasSize(1);
        assertThat(data.at("/tablas/leads/0/questionnaire_json").asText()).contains("Ganar fuerza");
        assertThat(data.at("/tablas/leads/0").has("questionnaire_token_hash")).isFalse();
        // Former-client data with his address and his devices, without secrets.
        assertThat(data.at("/tablas/push_subscriptions/0/user_agent").asText()).isEqualTo("Firefox");
        assertThat(data.at("/tablas/push_subscriptions/0").has("p256dh")).isFalse();
        assertThat(data.at("/tablas/email_messages_anteriores").findValuesAsText("subject")).contains("Hemos recibido tu solicitud");

        // Trainers have no "own data" export.
        assertThat(rest.exchange("/api/privacy/me/export", HttpMethod.GET, auth(trainer), byte[].class).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void erasureRequest_givesTheTrainerATask_andDeletingTheClientRemovesEverything() {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");
        assertThat(post("/api/public/questionnaire/" + token(lastSentEmail("ana@mail.com")), answers("1990-01-01"), null)
                .getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(submitReport(client, 70.5, null, 4).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(count("SELECT COUNT(*) FROM progress_photos")).isEqualTo(4);

        ResponseEntity<Map<String, Object>> requested = post("/api/privacy/me/deletion-request",
                Map.of("reason", "Dejo de entrenar"), client);
        assertThat(requested.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(requested.getBody().get("deletionRequestedAt")).isNotNull();
        assertThat(requested.getBody()).containsEntry("deletionDeadline", LocalDate.now().plusMonths(1).toString());
        assertThat(get("/api/auth/me", client).getBody().get("deletionRequestedAt")).isNotNull();
        assertThat(count("SELECT COUNT(*) FROM trainer_tasks WHERE client_id = ? AND priority = 'HIGH' AND title = ?",
                clientId, PrivacyService.DELETION_TASK_TITLE)).isEqualTo(1);
        // The reason stays in the task, not in e-mails.
        assertThat(lastSentEmail("trainer@adrifit.com")).contains("derecho de supresión").doesNotContain("Dejo de entrenar");
        assertThat(jdbc.queryForObject("SELECT description FROM trainer_tasks WHERE client_id = ?", String.class, clientId))
                .contains("Dejo de entrenar");
        assertThat(lastSentEmail("ana@mail.com")).contains("Hemos recibido tu petición");
        // Asking twice doesn't duplicate the task.
        post("/api/privacy/me/deletion-request", Map.of(), client);
        assertThat(count("SELECT COUNT(*) FROM trainer_tasks WHERE client_id = ?", clientId)).isEqualTo(1);

        // An earlier request with his e-mail that was never linked (must go) and one in the test space (must stay).
        Timestamp now = Timestamp.from(Instant.now());
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, consent_at, created_at, updated_at, sandbox) "
                + "VALUES ('Ana', 'Antes', 'ANA@mail.com', 'Primera solicitud', 'REJECTED', ?, ?, ?, FALSE)", now, now, now);
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, consent_at, created_at, updated_at, sandbox) "
                + "VALUES ('Ana', 'Pruebas', 'ana@mail.com', 'De pruebas', 'NEW', ?, ?, ?, TRUE)", now, now, now);

        // The trainer deletes the client: requests, questionnaire answers and e-mails go too.
        assertThat(count("SELECT COUNT(*) FROM leads WHERE client_id = ?", clientId)).isEqualTo(1);
        assertThat(delete("/api/clients/" + clientId, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForList("SELECT objective FROM leads WHERE LOWER(email) = 'ana@mail.com'", String.class))
                .containsExactly("De pruebas");
        assertThat(count("SELECT COUNT(*) FROM progress_photos")).isZero();
        assertThat(count("SELECT COUNT(*) FROM users WHERE email = 'ana@mail.com'")).isZero();
        // Only the confirmation that it is done remains, until the retention period.
        assertThat(jdbc.queryForList("SELECT subject FROM email_messages WHERE to_address = 'ana@mail.com'", String.class))
                .containsExactly("Tu cuenta de AdriFitt se ha eliminado");
    }

    @Test
    void theClientWithdrawsHisReview() {
        createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");
        assertThat(post("/api/testimonials/me", Map.of("rating", 5, "content", "Muy buen entrenador, lo recomiendo"), client)
                .getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(delete("/api/testimonials/me", client).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(count("SELECT COUNT(*) FROM testimonials")).isZero();
        assertThat(delete("/api/testimonials/me", client).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void retentionDeletesOldRequestsAndEmails_andFlagsFormerClients() {
        Instant old = Instant.now().minus(400, ChronoUnit.DAYS);
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, consent_at, created_at, updated_at, sandbox) "
                + "VALUES ('Vieja', 'Solicitud', 'vieja@mail.com', 'Objetivo antiguo', 'REJECTED', ?, ?, ?, FALSE)",
                Timestamp.from(old), Timestamp.from(old), Timestamp.from(old));
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, consent_at, created_at, updated_at, sandbox) "
                + "VALUES ('Nueva', 'Solicitud', 'nueva@mail.com', 'Objetivo reciente', 'NEW', ?, ?, ?, FALSE)",
                Timestamp.from(Instant.now()), Timestamp.from(Instant.now()), Timestamp.from(Instant.now()));
        jdbc.update("INSERT INTO email_messages (to_address, subject, html_body, type, status, mode, created_at, sandbox) "
                + "VALUES ('vieja@mail.com', 'Antiguo', '<p>x</p>', 'CUSTOM', 'SENT', 'test', ?, FALSE)", Timestamp.from(old));

        Long former = createClient(trainer, "ex", "ex@mail.com", "secret123");
        jdbc.update("UPDATE subscriptions SET active = FALSE, end_date = ? WHERE client_id = ?",
                java.sql.Date.valueOf(LocalDate.now().minusMonths(13)), former);

        RetentionService.Result result = retention.apply(LocalDate.now());
        assertThat(result.leadsDeleted()).isEqualTo(1);
        assertThat(result.emailsDeleted()).isEqualTo(1);
        assertThat(result.formerClientTasks()).isEqualTo(1);
        assertThat(jdbc.queryForList("SELECT email FROM leads WHERE client_id IS NULL", String.class)).containsExactly("nueva@mail.com");
        assertThat(count("SELECT COUNT(*) FROM trainer_tasks WHERE client_id = ? AND title = ?",
                former, RetentionService.FORMER_CLIENT_TASK_TITLE)).isEqualTo(1);
        // Not again while the task is pending or was closed less than a month ago; again after that.
        assertThat(retention.apply(LocalDate.now()).formerClientTasks()).isZero();
        jdbc.update("UPDATE trainer_tasks SET status = 'DONE', completed_at = ? WHERE client_id = ?",
                Timestamp.from(Instant.now().minus(40, ChronoUnit.DAYS)), former);
        assertThat(retention.apply(LocalDate.now()).formerClientTasks()).isEqualTo(1);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private static Map<String, Object> answers(String birthDate) {
        Map<String, Object> q = new HashMap<>();
        q.put("birthDate", birthDate);
        // Men: the check-ins in these tests send the men's body measurements (MEASUREMENTS_JSON).
        q.put("sex", "HOMBRE");
        q.put("heightCm", 165);
        q.put("weightKg", 62);
        q.put("answers", new HashMap<>(Map.of("objetivo", "Ganar fuerza", "alergias", "No", "enfermedades", "No", "lesiones", "No")));
        q.put("healthConsent", true);
        return q;
    }

    private static String token(String html) {
        Matcher m = Pattern.compile("/cuestionario/([A-Za-z0-9_-]+)").matcher(html);
        assertThat(m.find()).as("questionnaire link").isTrue();
        return m.group(1);
    }

    private static Map<String, byte[]> unzip(byte[] zip) throws IOException {
        Map<String, byte[]> entries = new HashMap<>();
        Set<String> seen = new HashSet<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry e;
            while ((e = in.getNextEntry()) != null) {
                assertThat(seen.add(e.getName())).as("duplicate entry " + e.getName()).isTrue();
                entries.put(e.getName(), in.readAllBytes());
            }
        }
        return entries;
    }
}
