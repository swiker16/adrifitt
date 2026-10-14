package com.adrifit.backend.bugreport;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.email.service.TestEmailSender.Delivered;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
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

class BugReportIT extends AbstractIntegrationTest {

    @Test
    void clientReportReachesEveryConfiguredAddressWithContextAndScreenshot() {
        String trainer = trainerToken();
        createClient(trainer, "laura", "laura@mail.com", "secret123");
        String laura = login("laura", "secret123");
        sentEmails.clear();
        Integer outbox = jdbc.queryForObject("SELECT COUNT(*) FROM email_messages", Integer.class);

        ResponseEntity<Map<String, Object>> response = send(laura, "No se guarda la serie <b>3</b>\nal pulsar Guardar",
                "/client/workout-log", "Error: boom\n at main-ABC.js:1", true);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        List<Delivered> sent = sentEmails.recent();
        assertThat(sent).extracting(Delivered::to).containsExactlyInAnyOrder("dev1@adrifit.test", "dev2@adrifit.test");
        Delivered mail = sent.get(0);
        assertThat(mail.replyTo()).isEqualTo("laura@mail.com");
        assertThat(mail.subject()).startsWith("[AdriFitt] Error reportado por laura: No se guarda la serie");
        assertThat(mail.attachments()).containsExactly("captura.png");
        assertThat(mail.htmlBody())
                .contains("Test User &middot; laura (cliente)", "/client/workout-log", "Error: boom", "&lt;b&gt;3&lt;/b&gt;<br>al pulsar")
                .doesNotContain("<b>3</b>");
        // Not in the outbox: the trainer's "Emails" section is for mail to clients.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_messages", Integer.class)).isEqualTo(outbox);
    }

    @Test
    void trainerCanReportToo() {
        assertThat(send(trainerToken(), "El calendario no carga", "/trainer/hoy", null, false).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(sentEmails.recent()).hasSize(2)
                .allSatisfy(m -> assertThat(m.htmlBody()).contains("trainer (entrenador)"))
                .allSatisfy(m -> assertThat(m.attachments()).isEmpty());
    }

    @Test
    void needsSignInADescriptionAndAnImage() {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("description", "Algo falla");
        assertThat(rest.exchange("/api/bug-reports", HttpMethod.POST, new HttpEntity<>(body, headers), MAP).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);

        String trainer = trainerToken();
        assertThat(send(trainer, "  ", null, null, false).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        MultiValueMap<String, Object> fake = new LinkedMultiValueMap<>();
        fake.add("description", "Mira la captura");
        fake.add("screenshot", file("captura.png", "esto no es una imagen".getBytes()));
        ResponseEntity<Map<String, Object>> notImage = post(trainer, fake);
        assertThat(notImage.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(sentEmails.recent()).isEmpty();
    }

    @Test
    void limitsReportsPerUser() {
        String trainer = trainerToken();
        createClient(trainer, "carlos", "carlos@mail.com", "secret123");
        String carlos = login("carlos", "secret123");
        for (int i = 0; i < BugReportService.MAX_PER_USER_PER_HOUR; i++) {
            assertThat(send(carlos, "Reporte número " + i, null, null, false).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        }
        assertThat(send(carlos, "Uno más", null, null, false).getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
    }

    private ResponseEntity<Map<String, Object>> send(String token, String description, String page, String lastError,
                                                     boolean screenshot) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("description", description);
        if (page != null) {
            body.add("page", page);
        }
        body.add("userAgent", "Mozilla/5.0 (iPhone)");
        body.add("screen", "390x844 @3x");
        body.add("standalone", "true");
        if (lastError != null) {
            body.add("lastError", lastError);
        }
        if (screenshot) {
            body.add("screenshot", file("pantalla.png", png()));
        }
        return post(token, body);
    }

    private ResponseEntity<Map<String, Object>> post(String token, MultiValueMap<String, Object> body) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/bug-reports", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    private static HttpEntity<ByteArrayResource> file(String name, byte[] data) {
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.IMAGE_PNG);
        return new HttpEntity<>(new ByteArrayResource(data) {
            @Override
            public String getFilename() {
                return name;
            }
        }, part);
    }
}
