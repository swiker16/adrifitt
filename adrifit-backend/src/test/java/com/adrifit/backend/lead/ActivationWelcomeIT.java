package com.adrifit.backend.lead;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * "Activar cuenta" page (GET /api/public/activation/{token}): besides name and username, the plan, the
 * sex (for "¡Bienvenida!") and the message the trainer wrote when accepting the request.
 */
class ActivationWelcomeIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void theLinkShowsThePlanTheSexAndTheTrainersMessage_alsoAfterResendingIt() {
        Long leadId = completedLead("marta@mail.com", "Marta", "MUJER", false);
        Map<String, Object> approve = new HashMap<>();
        approve.put("planId", planId("Premium"));
        approve.put("message", "He revisado tu cuestionario: empezamos el lunes 💪");
        assertThat(post("/api/leads/" + leadId + "/approve", approve, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        ResponseEntity<Map<String, Object>> info = get("/api/public/activation/" + activationToken("marta@mail.com"), null);
        assertThat(info.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(info.getBody())
                .containsEntry("firstName", "Marta")
                .containsEntry("email", "marta@mail.com")
                .containsEntry("planName", "Premium")
                .containsEntry("sex", "MUJER")
                .containsEntry("welcomeMessage", "He revisado tu cuestionario: empezamos el lunes 💪");

        // A new link (the old one stops working) keeps the same welcome.
        assertThat(post("/api/leads/" + leadId + "/resend-activation", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(get("/api/public/activation/" + activationToken("marta@mail.com"), null).getBody())
                .containsEntry("welcomeMessage", "He revisado tu cuestionario: empezamos el lunes 💪")
                .containsEntry("planName", "Premium");
    }

    @Test
    void withoutAMessage_thePageGetsNull_andTheSexAsGiven() {
        Long leadId = completedLead("dani@mail.com", "Dani", "HOMBRE", false);
        Map<String, Object> approve = new HashMap<>();
        approve.put("planId", planId("Básica"));
        approve.put("message", "   ");
        assertThat(post("/api/leads/" + leadId + "/approve", approve, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> info = get("/api/public/activation/" + activationToken("dani@mail.com"), null).getBody();
        assertThat(info)
                .containsEntry("firstName", "Dani")
                .containsEntry("planName", "Básica")
                .containsEntry("sex", "HOMBRE")
                .containsEntry("welcomeMessage", null);

        Long other = completedLead("alex@mail.com", "Alex", null, false);
        assertThat(post("/api/leads/" + other + "/approve", Map.of("planId", planId("Básica")), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        assertThat(get("/api/public/activation/" + activationToken("alex@mail.com"), null).getBody())
                .containsEntry("sex", null).containsEntry("welcomeMessage", null);
    }

    @Test
    void eachSpaceSeesTheMessageOfItsOwnRequest() {
        // A request accepted from the test account and a real one: each link shows its own trainer's words.
        Long test = completedLead("prueba@mail.com", "Prueba", "MUJER", true);
        Map<String, Object> approveTest = new HashMap<>();
        approveTest.put("planId", planId("Básica"));
        approveTest.put("message", "Mensaje de la cuenta de pruebas");
        assertThat(post("/api/leads/" + test + "/approve", approveTest, testTrainer()).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(count("SELECT COUNT(*) FROM clients c JOIN leads l ON l.client_id = c.id WHERE l.id = ? AND c.sandbox = TRUE", test))
                .isEqualTo(1);

        Long real = completedLead("real@mail.com", "Real", "MUJER", false);
        Map<String, Object> approveReal = new HashMap<>();
        approveReal.put("planId", planId("Premium"));
        approveReal.put("message", "Mensaje del entrenador real");
        assertThat(post("/api/leads/" + real + "/approve", approveReal, trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        assertThat(get("/api/public/activation/" + activationToken("prueba@mail.com"), null).getBody())
                .containsEntry("welcomeMessage", "Mensaje de la cuenta de pruebas").containsEntry("planName", "Básica");
        assertThat(get("/api/public/activation/" + activationToken("real@mail.com"), null).getBody())
                .containsEntry("welcomeMessage", "Mensaje del entrenador real").containsEntry("planName", "Premium");

        // The test trainer can't reach the real request (nor resend its link).
        assertThat(post("/api/leads/" + real + "/resend-activation", Map.of(), testTrainer()).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** A website request whose questionnaire is answered (the trainer can accept it). */
    private Long completedLead(String email, String name, String sex, boolean sandbox) {
        jdbc.update("INSERT INTO leads (first_name, last_name, email, objective, status, sex, consent_at, created_at, updated_at, sandbox) "
                        + "VALUES (?, ?, ?, ?, 'QUESTIONNAIRE_COMPLETED', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, ?)",
                name, "Gil", email, "Ponerme en forma", sex, sandbox);
        return jdbc.queryForObject("SELECT id FROM leads WHERE email = ?", Long.class, email);
    }

    /** Link of the last activation e-mail sent to that address. */
    private String activationToken(String email) {
        Matcher m = Pattern.compile("/activar/([A-Za-z0-9_-]+)").matcher(lastSentEmail(email));
        assertThat(m.find()).as("activation link in the e-mail").isTrue();
        return m.group(1);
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
