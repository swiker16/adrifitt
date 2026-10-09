package com.adrifit.backend.lead;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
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
 * Guided photo slots of the initial questionnaire (Frente, Perfil, Espalda, Otra): each photo keeps
 * its pose, the trainer sees it and it goes with the photo to the new client's gallery.
 */
class QuestionnairePhotoPoseIT extends AbstractIntegrationTest {

    private String trainer;
    private String ip;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        ip = "10.1." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250); // rate limit is per IP
    }

    @Test
    @SuppressWarnings("unchecked")
    void eachPhotoKeepsItsPose_upToTheClientGallery() throws Exception {
        String token = questionnaireLink("Nora", "nora@mail.com");
        // Front, side and back slots plus an extra one sent without a pose (= OTHER).
        ResponseEntity<String> sent = submit(token, 4, List.of("FRONT", "SIDE", "back"));
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);

        Long leadId = leadId("nora@mail.com");
        assertThat(jdbc.queryForList("SELECT pose FROM lead_photos WHERE lead_id = ? ORDER BY id", String.class, leadId))
                .containsExactly("FRONT", "SIDE", "BACK", "OTHER");

        // The trainer sees which one is which.
        Map<String, Object> view = (Map<String, Object>) get("/api/leads/" + leadId, trainer).getBody().get("questionnaire");
        List<Map<String, Object>> photos = (List<Map<String, Object>>) view.get("photos");
        assertThat(photos).extracting(p -> p.get("pose")).containsExactly("FRONT", "SIDE", "BACK", "OTHER");

        // Accepted: the "before" photos land in the gallery with their pose, ready to compare with check-ins.
        Map<String, Object> approve = new HashMap<>();
        approve.put("planId", planId("Básica"));
        assertThat(post("/api/leads/" + leadId + "/approve", approve, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        Long clientId = count("SELECT client_id FROM leads WHERE id = ?", leadId);
        assertThat(jdbc.queryForList("SELECT pose FROM progress_photos WHERE client_id = ? AND notes = 'Cuestionario inicial' ORDER BY id",
                String.class, clientId)).containsExactly("FRONT", "SIDE", "BACK", "OTHER");
    }

    @Test
    void aWrongPoseOrMorePosesThanPhotos_saveNothing() throws Exception {
        String token = questionnaireLink("Olga", "olga@mail.com");
        Long leadId = leadId("olga@mail.com");

        ResponseEntity<String> badPose = submit(token, 2, List.of("FRONT", "TOP"));
        assertThat(badPose.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(badPose.getBody()).contains("TOP");

        ResponseEntity<String> tooManyPoses = submit(token, 1, List.of("FRONT", "SIDE"));
        assertThat(tooManyPoses.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // Nothing was stored and the link still works.
        assertThat(count("SELECT COUNT(*) FROM lead_photos WHERE lead_id = ?", leadId)).isZero();
        assertThat(get("/api/public/questionnaire/" + token, null).getBody()).containsEntry("state", "OPEN");

        // Without poses (older app version) the photos are still accepted, as OTHER.
        assertThat(submit(token, 2, List.of()).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForList("SELECT pose FROM lead_photos WHERE lead_id = ? ORDER BY id", String.class, leadId))
                .containsExactly("OTHER", "OTHER");
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Contact request (Básica plan, man: the Básico questionnaire) and the link the trainer sends. */
    private String questionnaireLink(String name, String email) {
        Map<String, Object> body = new HashMap<>();
        body.put("firstName", name);
        body.put("lastName", "Prueba");
        body.put("email", email);
        body.put("objective", "Quiero ganar fuerza y masa muscular");
        body.put("planId", planId("Básica"));
        body.put("consent", true);
        body.put("sex", "HOMBRE");
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Forwarded-For", ip);
        assertThat(rest.exchange("/api/public/leads", HttpMethod.POST, new HttpEntity<>(body, headers), MAP).getStatusCode())
                .isEqualTo(HttpStatus.ACCEPTED);
        assertThat(post("/api/leads/" + leadId(email) + "/questionnaire", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        Matcher m = Pattern.compile("/cuestionario/([A-Za-z0-9_-]+)").matcher(lastSentEmail(email));
        assertThat(m.find()).as("link in email").isTrue();
        return m.group(1);
    }

    /** Answers of the Básico questionnaire plus {@code photos} PNGs and the given poses (fields "poses"). */
    private ResponseEntity<String> submit(String token, int photos, List<String> poses) throws Exception {
        Map<String, Object> q = new HashMap<>();
        q.put("birthDate", "1990-01-10");
        q.put("sex", "HOMBRE");
        q.put("heightCm", 180);
        q.put("weightKg", 82);
        q.put("answers", Map.of("objetivo", "Ganar masa muscular", "lesiones", "Ninguna"));
        q.put("healthConsent", true);
        MultiValueMap<String, Object> form = new LinkedMultiValueMap<>();
        HttpHeaders jsonPart = new HttpHeaders();
        jsonPart.setContentType(MediaType.APPLICATION_JSON);
        form.add("questionnaire", new HttpEntity<>(new ObjectMapper().writeValueAsString(q), jsonPart));
        List<Object> files = new ArrayList<>();
        for (int i = 0; i < photos; i++) {
            final int n = i;
            HttpHeaders imgPart = new HttpHeaders();
            imgPart.setContentType(MediaType.IMAGE_PNG);
            files.add(new HttpEntity<>(new ByteArrayResource(png()) {
                @Override
                public String getFilename() {
                    return "foto" + n + ".png";
                }
            }, imgPart));
        }
        form.put("photos", files);
        poses.forEach(p -> form.add("poses", p));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/public/questionnaire/" + token, HttpMethod.POST, new HttpEntity<>(form, headers), String.class);
    }

    private Long leadId(String email) {
        return count("SELECT MAX(id) FROM leads WHERE email = ?", email);
    }
}
