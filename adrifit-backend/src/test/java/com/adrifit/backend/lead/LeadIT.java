package com.adrifit.backend.lead;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/** Contact request → questionnaire → approval → activation (and the rejections). */
class LeadIT extends AbstractIntegrationTest {

    private String trainer;
    private String ip;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        ip = "10.0." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250); // rate limit is per IP
    }

    @Test
    void fullIntakeFlowCreatesAnActivatedClient() {
        assertThat(contact("Lucía", "lucia@mail.com", "Quiero perder 6 kg antes del verano").getStatusCode())
                .isEqualTo(HttpStatus.ACCEPTED);

        // Prospect gets a confirmation, the trainer a notification; the request shows up with a badge.
        assertThat(emails("lucia@mail.com")).extracting(e -> e.get("subject")).contains("Hemos recibido tu solicitud");
        assertThat(emails("trainer@adrifit.com")).extracting(e -> (String) e.get("subject")).anyMatch(s -> s.contains("Nueva solicitud de Lucía"));
        assertThat(get("/api/leads/counts", trainer).getBody()).containsEntry("newRequests", 1);
        assertThat(get("/api/dashboard/trainer", trainer).getBody()).containsEntry("pendingLeads", 1);
        Long leadId = leadId();

        // 1st filter: send the questionnaire with a personal message.
        ResponseEntity<Map<String, Object>> sent = post("/api/leads/" + leadId + "/questionnaire",
                Map.of("message", "¡Me encaja tu objetivo!"), trainer);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.OK);
        String html = lastEmailBody("lucia@mail.com");
        assertThat(html).contains("Me encaja tu objetivo!");
        String token = extract(html, "/cuestionario/([A-Za-z0-9_-]+)");
        assertThat(lastStoredBody("lucia@mail.com")).contains("Me encaja tu objetivo!", "[enlace oculto]").doesNotContain(token);

        Map<String, Object> info = get("/api/public/questionnaire/" + token, null).getBody();
        assertThat(info).containsEntry("state", "OPEN").containsEntry("firstName", "Lucía");
        // Premium plan + woman → the women's Premium questionnaire, with its measurements.
        @SuppressWarnings("unchecked")
        Map<String, Object> template = (Map<String, Object>) info.get("template");
        assertThat(template).containsEntry("id", "PREMIUM_MUJER").containsEntry("sex", "MUJER");
        assertThat((List<?>) template.get("measurements")).hasSize(8);

        // A measurement missing → rejected by validation.
        Map<String, Object> answers = questionnaire();
        @SuppressWarnings("unchecked")
        Map<String, Object> measures = (Map<String, Object>) answers.get("measurements");
        measures.remove("gluteo");
        assertThat(post("/api/public/questionnaire/" + token, answers, null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        measures.put("gluteo", 98);
        // A 1-10 answer out of range → rejected.
        @SuppressWarnings("unchecked")
        Map<String, Object> text = (Map<String, Object>) answers.get("answers");
        text.put("insomnio", "12");
        assertThat(post("/api/public/questionnaire/" + token, answers, null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        text.put("insomnio", "3");
        text.put("lesiones", "Condromalacia rotuliana en la rodilla derecha");
        answers.put("healthConsent", false);
        assertThat(post("/api/public/questionnaire/" + token, answers, null).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        answers.put("healthConsent", true);
        assertThat(post("/api/public/questionnaire/" + token, answers, null).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);

        // Link can't be reused; trainer notified with the health warning.
        assertThat(get("/api/public/questionnaire/" + token, null).getBody()).containsEntry("state", "COMPLETED");
        assertThat(post("/api/public/questionnaire/" + token, answers, null).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        // GDPR: no health data in the e-mail (the app highlights it).
        assertThat(lastEmailBody("trainer@adrifit.com")).contains("ha completado el cuestionario").doesNotContain("Condromalacia", "lesiones");
        Map<String, Object> detail = get("/api/leads/" + leadId, trainer).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> lead = (Map<String, Object>) detail.get("lead");
        assertThat(lead).containsEntry("status", "QUESTIONNAIRE_COMPLETED").containsEntry("healthFlag", true);
        assertThat(detail).containsEntry("questionnaireTemplate", "PREMIUM_MUJER").containsEntry("sex", "MUJER");
        @SuppressWarnings("unchecked")
        Map<String, Object> view = (Map<String, Object>) detail.get("questionnaire");
        assertThat(view).containsEntry("planName", "Premium").containsEntry("healthFlag", true);
        assertThat(view.toString()).contains("Cintura", "72 cm", "Condromalacia", "Ciclo menstrual", "3 / 10");

        // Approve → client + subscription + activation email (no temporary password by email).
        Map<String, Object> approve = new HashMap<>();
        approve.put("planId", planId("Premium"));
        approve.put("billingPeriod", "QUARTERLY");
        approve.put("message", "Empezamos el lunes 💪");
        ResponseEntity<Map<String, Object>> approved = post("/api/leads/" + leadId + "/approve", approve, trainer);
        assertThat(approved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(approved.getBody()).containsEntry("activationPending", true);
        Long clientId = count("SELECT client_id FROM leads WHERE id = ?", leadId);
        String activationHtml = lastEmailBody("lucia@mail.com");
        assertThat(activationHtml).contains("Activar mi cuenta", "Empezamos el lunes", "Premium").doesNotContain("Contraseña temporal");
        String activationToken = extract(activationHtml, "/activar/([A-Za-z0-9_-]+)");
        assertThat(lastStoredBody("lucia@mail.com")).contains("Activar mi cuenta", "[enlace oculto]").doesNotContain(activationToken);
        assertThat(count("SELECT COUNT(*) FROM subscriptions WHERE client_id = ? AND billing_period = 'QUARTERLY'", clientId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT notes FROM clients WHERE id = ?", String.class, clientId)).contains("Condromalacia");
        assertThat(jdbc.queryForObject("SELECT sex FROM clients WHERE id = ?", String.class, clientId)).isEqualTo("MUJER");

        // Activation: choose password, get signed in, can't reuse the link.
        Map<String, Object> act = get("/api/public/activation/" + activationToken, null).getBody();
        assertThat(act).containsEntry("firstName", "Lucía");
        assertThat(post("/api/public/activation/" + activationToken, Map.of("password", "corta"), null).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        ResponseEntity<Map<String, Object>> activated = post("/api/public/activation/" + activationToken,
                Map.of("password", "MiClaveSegura1"), null);
        assertThat(activated.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(activated.getBody()).containsEntry("mustChangePassword", false).containsEntry("role", "CLIENT");
        String clientToken = (String) activated.getBody().get("token");
        assertThat(get("/api/auth/me", clientToken).getBody()).containsEntry("clientId", clientId.intValue());
        assertThat(login((String) act.get("username"), "MiClaveSegura1")).isNotBlank();
        assertThat(get("/api/public/activation/" + activationToken, null).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/leads/" + leadId + "/resend-activation", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // The questionnaire stays in the client file.
        Map<String, Object> clientQ = get("/api/clients/" + clientId + "/questionnaire", trainer).getBody();
        assertThat(clientQ).containsEntry("template", "PREMIUM_MUJER");
        assertThat(clientQ.toString()).contains("Perder 6 kg", "Condromalacia", "Glúteo");
        assertThat(get("/api/leads/counts", trainer).getBody()).containsEntry("accepted", 1).containsEntry("newRequests", 0);
    }

    @Test
    void rejectAfterRequestAndAfterQuestionnaire() {
        contact("Pedro", "pedro@mail.com", "Quiero ganar masa muscular");
        Long first = leadId();
        ResponseEntity<Map<String, Object>> rejected = post("/api/leads/" + first + "/reject",
                Map.of("message", "Ahora mismo tengo la agenda completa"), trainer);
        assertThat(rejected.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastEmailBody("pedro@mail.com")).contains("Lo sentimos", "agenda completa");
        assertThat(post("/api/leads/" + first + "/questionnaire", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        contact("Marta", "marta@mail.com", "Mejorar mi salud y mi energía");
        Long second = leadId("marta@mail.com");
        post("/api/leads/" + second + "/questionnaire", Map.of(), trainer);
        String token = extract(lastEmailBody("marta@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        post("/api/public/questionnaire/" + token, questionnaire(), null);
        assertThat(post("/api/leads/" + second + "/reject", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastEmailBody("marta@mail.com")).contains("Lo sentimos");
        assertThat(get("/api/public/questionnaire/" + token, null).getBody()).containsEntry("state", "CLOSED");
        assertThat(count("SELECT COUNT(*) FROM clients")).isZero();

        // GDPR: the trainer can delete the request with its health data.
        assertThat(delete("/api/leads/" + second, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(count("SELECT COUNT(*) FROM leads WHERE id = ?", second)).isZero();
    }

    @Test
    void spamDuplicatesAndExistingClientsAreHandled() {
        // Honeypot filled → silently ignored.
        Map<String, Object> bot = contactBody("Bot", "bot@spam.com", "Compra seguidores baratos ya");
        bot.put("website", "http://spam.example");
        assertThat(postWithIp("/api/public/leads", bot).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(count("SELECT COUNT(*) FROM leads")).isZero();

        // Same email with an open request → not duplicated.
        contact("Ana", "ana@mail.com", "Quiero volver a entrenar");
        contact("Ana", "ANA@mail.com", "Quiero volver a entrenar (2)");
        assertThat(count("SELECT COUNT(*) FROM leads")).isEqualTo(1);

        // Already a client → no request, friendly email instead.
        createClient(trainer, "laura", "laura@mail.com", "laura12345");
        contact("Laura", "laura@mail.com", "Quiero cambiar de plan");
        assertThat(count("SELECT COUNT(*) FROM leads WHERE email = 'laura@mail.com' AND for_client = FALSE")).isZero();
        assertThat(lastEmailBody("laura@mail.com")).contains("Ya tienes cuenta");

        // Consent is mandatory; rate limit per IP.
        Map<String, Object> noConsent = contactBody("Sin", "sin@mail.com", "Objetivo sin consentimiento");
        noConsent.put("consent", false);
        assertThat(postWithIp("/api/public/leads", noConsent).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        int accepted = 0;
        for (int i = 0; i < 11; i++) {
            if (contact("Flood" + i, "flood" + i + "@mail.com", "Mensaje número " + i).getStatusCode() == HttpStatus.ACCEPTED) {
                accepted++;
            }
        }
        assertThat(accepted).isLessThan(11);
    }

    @Test
    void expiredQuestionnaireLinkIsRefused() {
        contact("Iván", "ivan@mail.com", "Preparar una carrera de 10 km");
        Long id = leadId();
        post("/api/leads/" + id + "/questionnaire", Map.of(), trainer);
        String token = extract(lastEmailBody("ivan@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        jdbc.update("UPDATE leads SET questionnaire_expires_at = ? WHERE id = ?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)), id);
        assertThat(get("/api/public/questionnaire/" + token, null).getBody()).containsEntry("state", "EXPIRED");
        assertThat(post("/api/public/questionnaire/" + token, questionnaire(), null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(get("/api/public/questionnaire/not-a-token", null).getBody()).containsEntry("state", "CLOSED");

        // Resend: new link works, old one doesn't.
        post("/api/leads/" + id + "/questionnaire", Map.of(), trainer);
        String fresh = extract(lastEmailBody("ivan@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        assertThat(fresh).isNotEqualTo(token);
        assertThat(get("/api/public/questionnaire/" + fresh, null).getBody()).containsEntry("state", "OPEN");
        assertThat(get("/api/public/questionnaire/" + token, null).getBody()).containsEntry("state", "CLOSED");
        // Public endpoints never expose trainer data.
        assertThat(rest.exchange("/api/leads", HttpMethod.GET, auth(null), String.class).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void listShowsWhenEachQuestionnaireLinkExpires() {
        contact("Nora", "nora@mail.com", "Quiero mejorar mi resistencia");
        Long fresh = leadId("nora@mail.com");
        contact("Óscar", "oscar@mail.com", "Quiero perder grasa abdominal");
        Long stale = leadId("oscar@mail.com");
        contact("Sara", "sara@mail.com", "Quiero ganar fuerza en las piernas");
        Long untouched = leadId("sara@mail.com");
        Map<String, Object> noPlan = contactBody("Pablo", "pablo@mail.com", "Todavía no sé qué plan quiero");
        noPlan.remove("planId");
        postWithIp("/api/public/leads", noPlan);
        Long planless = leadId("pablo@mail.com");
        post("/api/leads/" + fresh + "/questionnaire", Map.of(), trainer);
        post("/api/leads/" + stale + "/questionnaire", Map.of(), trainer);
        jdbc.update("UPDATE leads SET questionnaire_expires_at = ? WHERE id = ?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)), stale);

        // The list says until when each link works and which ones need a new one (the screen offers "Reenviar").
        List<Map<String, Object>> list = getList("/api/leads", trainer).getBody();
        Map<String, Object> f = byId(list, fresh);
        assertThat(f).containsEntry("status", "QUESTIONNAIRE_SENT").containsEntry("questionnaireExpired", false);
        java.time.Instant expires = java.time.Instant.parse((String) f.get("questionnaireExpiresAt"));
        assertThat(expires).isBetween(java.time.Instant.now().plus(java.time.Duration.ofDays(13)),
                java.time.Instant.now().plus(java.time.Duration.ofDays(15)));
        assertThat(byId(list, stale)).containsEntry("status", "QUESTIONNAIRE_SENT").containsEntry("questionnaireExpired", true)
                .extractingByKey("questionnaireExpiresAt").isNotNull();
        assertThat(byId(list, untouched)).containsEntry("status", "NEW").containsEntry("questionnaireExpired", false)
                .containsEntry("questionnaireExpiresAt", null);
        // The plan each one is interested in comes with the list (looked up once for all of them), also with no plan.
        assertThat(list).filteredOn(l -> !planless.equals(((Number) l.get("id")).longValue()))
                .hasSize(3).allSatisfy(l -> assertThat(l).containsEntry("preferredPlanName", "Premium"));
        assertThat(byId(list, planless)).containsEntry("preferredPlanId", null).containsEntry("preferredPlanName", null);
        // A list where no request has a plan still works (no plan lookup at all).
        post("/api/leads/" + planless + "/reject", Map.of(), trainer);
        assertThat(getList("/api/leads?status=REJECTED", trainer).getBody()).singleElement()
                .satisfies(l -> assertThat(l).containsEntry("firstName", "Pablo").containsEntry("preferredPlanName", null));
        // Same in the filtered list and in the detail.
        assertThat(getList("/api/leads?status=QUESTIONNAIRE_SENT", trainer).getBody())
                .extracting(l -> l.get("questionnaireExpired")).containsExactlyInAnyOrder(false, true);
        assertThat(get("/api/leads/" + stale, trainer).getBody()).containsEntry("questionnaireExpired", true);

        // Resending gives a new link: no longer expired.
        post("/api/leads/" + stale + "/questionnaire", Map.of(), trainer);
        assertThat(byId(getList("/api/leads", trainer).getBody(), stale)).containsEntry("questionnaireExpired", false);
    }

    @Test
    void basicPlanGetsTheBasicQuestionnaire_photosGoToTheClientGallery() throws Exception {
        Map<String, Object> body = contactBody("Mario", "mario@mail.com", "Quiero ganar fuerza y masa muscular");
        body.put("planId", planId("Básica"));
        body.put("sex", "HOMBRE");
        postWithIp("/api/public/leads", body);
        Long id = leadId("mario@mail.com");
        assertThat(get("/api/leads/" + id, trainer).getBody()).containsEntry("suggestedTemplate", "BASICO");
        post("/api/leads/" + id + "/questionnaire", Map.of(), trainer);
        String token = extract(lastEmailBody("mario@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        @SuppressWarnings("unchecked")
        Map<String, Object> template = (Map<String, Object>) get("/api/public/questionnaire/" + token, null).getBody().get("template");
        assertThat(template).containsEntry("id", "BASICO");
        assertThat((List<?>) template.get("measurements")).isEmpty();

        Map<String, Object> q = new HashMap<>();
        q.put("birthDate", "1990-01-10");
        q.put("sex", "HOMBRE");
        q.put("heightCm", 180);
        q.put("weightKg", 82);
        q.put("answers", Map.of("objetivo", "Ganar masa muscular", "lesiones", "Ninguna"));
        q.put("healthConsent", true);
        org.springframework.util.MultiValueMap<String, Object> form = new org.springframework.util.LinkedMultiValueMap<>();
        HttpHeaders jsonPart = new HttpHeaders();
        jsonPart.setContentType(MediaType.APPLICATION_JSON);
        form.add("questionnaire", new HttpEntity<>(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(q), jsonPart));
        for (int i = 0; i < 3; i++) {
            final int n = i;
            HttpHeaders imgPart = new HttpHeaders();
            imgPart.setContentType(MediaType.IMAGE_PNG);
            form.add("photos", new HttpEntity<>(new org.springframework.core.io.ByteArrayResource(png()) {
                @Override
                public String getFilename() {
                    return "pose" + n + ".png";
                }
            }, imgPart));
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        assertThat(rest.exchange("/api/public/questionnaire/" + token, HttpMethod.POST, new HttpEntity<>(form, headers), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);

        Map<String, Object> detail = get("/api/leads/" + id, trainer).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> view = (Map<String, Object>) detail.get("questionnaire");
        // "Ninguna" is not a health warning.
        assertThat(view).containsEntry("template", "BASICO").containsEntry("healthFlag", false);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> photos = (List<Map<String, Object>>) view.get("photos");
        assertThat(photos).hasSize(3);
        ResponseEntity<byte[]> leadPhoto = rest.exchange((String) photos.get(0).get("url"), HttpMethod.GET, auth(trainer), byte[].class);
        assertThat(leadPhoto.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(leadPhoto.getHeaders().getCacheControl()).as("not kept in the browser cache").contains("no-store");
        assertThat(rest.exchange((String) photos.get(0).get("url"), HttpMethod.GET, auth(null), byte[].class).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);

        Map<String, Object> approve = new HashMap<>();
        approve.put("planId", planId("Básica"));
        post("/api/leads/" + id + "/approve", approve, trainer);
        Long clientId = count("SELECT client_id FROM leads WHERE id = ?", id);
        assertThat(count("SELECT COUNT(*) FROM progress_photos WHERE client_id = ? AND notes = 'Cuestionario inicial'", clientId)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT sex FROM clients WHERE id = ?", String.class, clientId)).isEqualTo("HOMBRE");
    }

    @Test
    void trainerCanSendAnotherQuestionnaire() {
        Map<String, Object> body = contactBody("Sara", "sara@mail.com", "Quiero mejorar mi composición corporal");
        postWithIp("/api/public/leads", body);
        Long id = leadId("sara@mail.com");
        assertThat(get("/api/leads/" + id, trainer).getBody()).containsEntry("suggestedTemplate", "PREMIUM_MUJER");
        assertThat(post("/api/leads/" + id + "/questionnaire", Map.of("template", "BASICO"), trainer).getBody())
                .containsEntry("questionnaireTemplate", "BASICO");
        assertThat(post("/api/leads/" + id + "/questionnaire", Map.of("template", "OTRO"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(post("/api/leads/" + id + "/questionnaire", Map.of("template", "no válido"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    @SuppressWarnings("unchecked")
    void trainerCreatesMoreQuestionnaires_sendsOne_andDeletesIt() {
        // A copy of the women's Premium with its own title.
        ResponseEntity<Map<String, Object>> created = post("/api/questionnaires",
                Map.of("title", "Recomposición · mujer", "copyOf", "PREMIUM_MUJER"), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("builtIn", false).containsEntry("customized", true);
        Map<String, Object> template = (Map<String, Object>) created.getBody().get("template");
        String id = (String) template.get("id");
        assertThat(id).startsWith("C_");
        assertThat(template).containsEntry("title", "Recomposición · mujer").containsEntry("sex", "MUJER");
        assertThat(post("/api/questionnaires", Map.of("title", " "), trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // Listed after the three originals, and editable.
        List<Map<String, Object>> all = getList("/api/questionnaires", trainer).getBody();
        assertThat(all).hasSize(4);
        assertThat(all.subList(0, 3)).allSatisfy(t -> assertThat(t).containsEntry("builtIn", true));
        Map<String, Object> request = new HashMap<>(template);
        request.put("title", "Recomposición");
        request.put("measurements", List.of("cintura"));
        assertThat(((Map<String, Object>) put("/api/questionnaires/" + id, request, trainer).getBody().get("template")))
                .containsEntry("title", "Recomposición");
        assertThat(rest.exchange("/api/questionnaires/" + id + "/custom", HttpMethod.DELETE, auth(trainer), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // Sent to a request: the prospect answers it.
        postWithIp("/api/public/leads", contactBody("Irene", "irene@mail.com", "Quiero perder grasa"));
        Long lead = leadId("irene@mail.com");
        assertThat(post("/api/leads/" + lead + "/questionnaire", Map.of("template", id), trainer).getBody())
                .containsEntry("questionnaireTemplate", id);
        // Personal subject (the old one went to Gmail's Promotions) and a plain-text version is built from it.
        assertThat(emails("irene@mail.com")).extracting(e -> (String) e.get("subject"))
                .contains("Irene, tu cuestionario para empezar con Adri");
        String token = extract(lastEmailBody("irene@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        assertThat(((Map<String, Object>) get("/api/public/questionnaire/" + token, null).getBody().get("template")))
                .containsEntry("title", "Recomposición");

        // While it is pending it can't be deleted; once answered it can, and the answers keep their form.
        assertThat(rest.exchange("/api/questionnaires/" + id, HttpMethod.DELETE, auth(trainer), String.class).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(post("/api/public/questionnaire/" + token, questionnaire(), null).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(rest.exchange("/api/questionnaires/" + id, HttpMethod.DELETE, auth(trainer), String.class).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(getList("/api/questionnaires", trainer).getBody()).hasSize(3);
        assertThat(get("/api/leads/" + lead, trainer).getBody().toString()).contains("Recomposición");

        // The originals can't be deleted.
        assertThat(rest.exchange("/api/questionnaires/BASICO", HttpMethod.DELETE, auth(trainer), String.class).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
    }

    @Test
    @SuppressWarnings("unchecked")
    void trainerEditsAQuestionnaire_answersAlreadySentKeepTheirForm() {
        // A questionnaire answered with the original form.
        postWithIp("/api/public/leads", contactBody("Eva", "eva@mail.com", "Quiero ganar fuerza"));
        Long first = leadId("eva@mail.com");
        post("/api/leads/" + first + "/questionnaire", Map.of(), trainer);
        String token1 = extract(lastEmailBody("eva@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        assertThat(post("/api/public/questionnaire/" + token1, questionnaire(), null).getStatusCode().is2xxSuccessful()).isTrue();

        // The trainer sees the three questionnaires and edits the women's Premium one.
        List<Map<String, Object>> all = getList("/api/questionnaires", trainer).getBody();
        assertThat(all).hasSize(3).allSatisfy(t -> assertThat(t).containsEntry("customized", false));
        Map<String, Object> admin = get("/api/questionnaires/PREMIUM_MUJER", trainer).getBody();
        assertThat((List<?>) admin.get("availableMeasurements")).hasSize(8);
        Map<String, Object> template = (Map<String, Object>) admin.get("template");
        List<Map<String, Object>> sections = (List<Map<String, Object>>) template.get("sections");
        Map<String, Object> firstSection = sections.get(0);
        List<Map<String, Object>> questions = (List<Map<String, Object>>) firstSection.get("questions");
        String renamedId = (String) questions.get(0).get("id");
        String oldLabel = (String) questions.get(0).get("label");
        questions.get(0).put("label", "Pregunta renombrada por Adri");
        questions.add(new HashMap<>(Map.of("label", "¿Qué deporte practicas?", "type", "TEXT")));
        Map<String, Object> request = new HashMap<>(template);
        request.put("title", "Mi Premium");
        request.put("measurements", List.of("cintura", "gluteo"));

        // Validation: no goal question → rejected.
        List<Map<String, Object>> noGoal = sections.stream().map(s -> {
            Map<String, Object> copy = new HashMap<>(s);
            copy.put("questions", ((List<Map<String, Object>>) s.get("questions")).stream()
                    .map(q -> { Map<String, Object> c = new HashMap<>(q); c.put("goal", false); return c; }).toList());
            return copy;
        }).toList();
        Map<String, Object> bad = new HashMap<>(request);
        bad.put("sections", noGoal);
        assertThat(put("/api/questionnaires/PREMIUM_MUJER", bad, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        Map<String, Object> badMeasure = new HashMap<>(request);
        badMeasure.put("measurements", List.of("cuello"));
        assertThat(put("/api/questionnaires/PREMIUM_MUJER", badMeasure, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(put("/api/questionnaires/PREMIUM_MUJER", request, null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);

        ResponseEntity<Map<String, Object>> saved = put("/api/questionnaires/PREMIUM_MUJER", request, trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(saved.getBody()).containsEntry("customized", true);
        Map<String, Object> edited = (Map<String, Object>) saved.getBody().get("template");
        assertThat(edited).containsEntry("title", "Mi Premium").containsEntry("sex", "MUJER");
        List<Map<String, Object>> editedQuestions = (List<Map<String, Object>>)
                ((List<Map<String, Object>>) edited.get("sections")).get(0).get("questions");
        assertThat(editedQuestions.get(0)).containsEntry("id", renamedId).containsEntry("label", "Pregunta renombrada por Adri");
        String newId = (String) editedQuestions.get(editedQuestions.size() - 1).get("id");
        assertThat(newId).isNotBlank();
        assertThat((List<?>) edited.get("measurements")).hasSize(2);

        // A new prospect gets the edited questionnaire.
        postWithIp("/api/public/leads", contactBody("Ana", "ana@mail.com", "Quiero ganar fuerza"));
        Long second = leadId("ana@mail.com");
        post("/api/leads/" + second + "/questionnaire", Map.of(), trainer);
        String token2 = extract(lastEmailBody("ana@mail.com"), "/cuestionario/([A-Za-z0-9_-]+)");
        Map<String, Object> info = (Map<String, Object>) get("/api/public/questionnaire/" + token2, null).getBody().get("template");
        assertThat(info).containsEntry("title", "Mi Premium");
        Map<String, Object> answers = questionnaire();
        ((Map<String, Object>) answers.get("answers")).put(newId, "Pádel");
        assertThat(post("/api/public/questionnaire/" + token2, answers, null).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(get("/api/leads/" + second, trainer).getBody().toString()).contains("¿Qué deporte practicas?", "Pádel");

        // The first questionnaire still reads with the form it was answered with.
        String firstView = get("/api/leads/" + first, trainer).getBody().toString();
        assertThat(firstView).doesNotContain("Mi Premium");

        // Restoring the original.
        ResponseEntity<String> reset = rest.exchange("/api/questionnaires/PREMIUM_MUJER/custom", HttpMethod.DELETE, auth(trainer), String.class);
        assertThat(reset.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> original = (Map<String, Object>) get("/api/questionnaires/PREMIUM_MUJER", trainer).getBody().get("template");
        assertThat(original.toString()).contains(oldLabel).doesNotContain("Mi Premium");
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private ResponseEntity<Map<String, Object>> contact(String name, String email, String objective) {
        return postWithIp("/api/public/leads", contactBody(name, email, objective));
    }

    private Map<String, Object> contactBody(String name, String email, String objective) {
        Map<String, Object> body = new HashMap<>();
        body.put("firstName", name);
        body.put("lastName", "Prueba");
        body.put("email", email);
        body.put("phone", "600123123");
        body.put("objective", objective);
        body.put("planId", planId("Premium"));
        body.put("consent", true);
        body.put("sex", "MUJER");
        return body;
    }

    private ResponseEntity<Map<String, Object>> postWithIp(String url, Object body) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Forwarded-For", ip);
        return rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    private Map<String, Object> questionnaire() {
        Map<String, Object> q = new HashMap<>();
        q.put("birthDate", "1995-05-20");
        q.put("heightCm", 165);
        q.put("weightKg", 68.5);
        Map<String, Object> answers = new HashMap<>();
        answers.put("objetivo", "Perder 6 kg antes del verano");
        answers.put("presion_arterial", "12/8");
        answers.put("periodo_regulado", "Sí, cada 28 días");
        answers.put("alergias", "No");
        answers.put("trabajo_fisico", "4");
        q.put("answers", answers);
        Map<String, Object> measures = new HashMap<>();
        for (String k : List.of("pecho", "cintura", "brazo", "muslo_d", "muslo_i", "gluteo", "gemelo_d", "gemelo_i")) {
            measures.put(k, 50);
        }
        measures.put("cintura", 72);
        q.put("measurements", measures);
        q.put("planId", planId("Premium"));
        q.put("billingPeriod", "MONTHLY");
        q.put("healthConsent", true);
        return q;
    }

    private Long leadId() {
        return count("SELECT MAX(id) FROM leads");
    }

    private static Map<String, Object> byId(List<Map<String, Object>> list, Long id) {
        return list.stream().filter(l -> id.equals(((Number) l.get("id")).longValue())).findFirst()
                .orElseThrow(() -> new AssertionError("lead " + id + " not in the list"));
    }

    private Long leadId(String email) {
        return count("SELECT MAX(id) FROM leads WHERE email = ?", email);
    }

    private List<Map<String, Object>> emails(String to) {
        return jdbc.queryForList("SELECT subject, html_body FROM email_messages WHERE to_address = ? ORDER BY id", to);
    }

    /** As sent (with its links). */
    private String lastEmailBody(String to) {
        return lastSentEmail(to);
    }

    /** The copy kept in the outbox (links hidden). */
    private String lastStoredBody(String to) {
        return jdbc.queryForObject("SELECT html_body FROM email_messages WHERE to_address = ? ORDER BY id DESC LIMIT 1", String.class, to);
    }

    private static String extract(String html, String regex) {
        Matcher m = Pattern.compile(regex).matcher(html);
        assertThat(m.find()).as("link in email").isTrue();
        return m.group(1);
    }

    @SuppressWarnings("unused")
    private static String unique() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
