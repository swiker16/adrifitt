package com.adrifit.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.auth.service.PasswordResetService;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** "¿Has olvidado tu contraseña?": e-mail with a single-use link, for clients and the trainer. */
class PasswordResetIT extends AbstractIntegrationTest {

    @Test
    void clientResetsThePasswordFromTheEmailLink() {
        createClient(trainerToken(), "olvido", "olvido@mail.com", "vieja-clave-1");

        assertThat(post("/api/public/password-reset", Map.of("emailOrUsername", "OLVIDO@mail.com"), null).getStatusCode())
                .isEqualTo(HttpStatus.ACCEPTED);
        String token = linkToken("olvido@mail.com");
        // The copy kept in the outbox can't be used to take over the account: the link is hidden there.
        String stored = jdbc.queryForObject("SELECT html_body FROM email_messages WHERE to_address = ? AND type = 'PASSWORD_RESET'",
                String.class, "olvido@mail.com");
        assertThat(stored).contains("[enlace oculto]", "Restablece tu contrase").doesNotContain(token, "/restablecer/");
        Long emailId = count("SELECT id FROM email_messages WHERE to_address = ? AND type = 'PASSWORD_RESET'", "olvido@mail.com");
        assertThat((String) get("/api/emails/" + emailId, trainerToken()).getBody().get("htmlBody")).doesNotContain(token);

        assertThat(get("/api/public/password-reset/" + token, null).getBody()).containsEntry("username", "olvido")
                .containsEntry("firstName", "Test");
        ResponseEntity<Map<String, Object>> reset = post("/api/public/password-reset/" + token, Map.of("password", "nueva-clave-1"), null);
        assertThat(reset.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat((String) reset.getBody().get("token")).isNotBlank();   // signed in straight away

        assertThat(login("olvido", "nueva-clave-1")).isNotBlank();
        assertThat(post("/api/auth/login", Map.of("username", "olvido", "password", "vieja-clave-1"), null).getStatusCode())
                .isEqualTo(HttpStatus.UNAUTHORIZED);
        // Single use.
        assertThat(post("/api/public/password-reset/" + token, Map.of("password", "otra-clave-1"), null).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void theLinkSaysWhenItExpires_soThePageCanCountDownTheMinutesLeft() {
        createClient(trainerToken(), "caduca", "caduca@mail.com", "vieja-clave-1");
        java.time.Instant before = java.time.Instant.now();
        post("/api/public/password-reset", Map.of("emailOrUsername", "caduca"), null);
        String token = linkToken("caduca@mail.com");

        ResponseEntity<Map<String, Object>> info = get("/api/public/password-reset/" + token, null);
        assertThat(info.getStatusCode()).isEqualTo(HttpStatus.OK);
        // An ISO-8601 instant, one hour after the request (PasswordResetService.VALIDITY).
        java.time.Instant expiresAt = java.time.Instant.parse((String) info.getBody().get("expiresAt"));
        assertThat(expiresAt).isBetween(before.plus(PasswordResetService.VALIDITY).minusSeconds(5),
                java.time.Instant.now().plus(PasswordResetService.VALIDITY).plusSeconds(5));
        // The same moment the server checks against.
        java.sql.Timestamp stored = jdbc.queryForObject("SELECT reset_expires_at FROM users WHERE username = ?",
                java.sql.Timestamp.class, "caduca");
        assertThat(expiresAt.toEpochMilli()).isEqualTo(stored.toInstant().toEpochMilli());
    }

    @Test
    void trainerByUsername_expiredLinks_andUnknownAccountsSayNothing() {
        assertThat(post("/api/public/password-reset", Map.of("emailOrUsername", TRAINER_USERNAME), null).getStatusCode())
                .isEqualTo(HttpStatus.ACCEPTED);
        String token = linkToken("trainer@adrifit.com");
        jdbc.update("UPDATE users SET reset_expires_at = ? WHERE username = ?",
                java.sql.Timestamp.from(java.time.Instant.now().minusSeconds(60)), TRAINER_USERNAME);
        ResponseEntity<Map<String, Object>> expired = post("/api/public/password-reset/" + token, Map.of("password", "nueva-clave-1"), null);
        assertThat(expired.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) expired.getBody().get("message")).contains("caducado");

        long before = count("SELECT COUNT(*) FROM email_messages");
        assertThat(post("/api/public/password-reset", Map.of("emailOrUsername", "nadie@mail.com"), null).getStatusCode())
                .isEqualTo(HttpStatus.ACCEPTED);
        assertThat(count("SELECT COUNT(*) FROM email_messages")).isEqualTo(before);
        assertThat(post("/api/public/password-reset", Map.of("emailOrUsername", " "), null).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void tenRequestsPerIpAndHour_withTheIpReportedByTheProxy_notAForgedOne() {
        String ip = "203.0.113." + (int) (Math.random() * 250);   // the limit lives as long as the server
        for (int i = 0; i < 10; i++) {
            assertThat(forgotFrom(ip).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        }
        ResponseEntity<Map<String, Object>> blocked = forgotFrom(ip);
        assertThat(blocked.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) blocked.getBody().get("message")).startsWith("Demasiados intentos");
        // Writing another IP first doesn't help: the proxy appends the real one, and that is the one used.
        assertThat(forgotFrom("198.51.100.4, " + ip).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(forgotFrom(ip + ", 198.51.100.4").getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
    }

    @Test
    void ipv6_countsPerSlash64_soRotatingAddressesDoesNotHelp() {
        // Random /64 (the limit lives as long as the server).
        String net = "2001:db8:" + Integer.toHexString((int) (Math.random() * 0xffff)) + ":"
                + Integer.toHexString((int) (Math.random() * 0xffff)) + ":";
        for (int i = 0; i < 10; i++) {
            assertThat(forgotFrom(net + "0:0:0:" + Integer.toHexString(i + 1)).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        }
        assertThat(forgotFrom(net + "abcd:ef01:2345:6789").getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    private ResponseEntity<Map<String, Object>> forgotFrom(String forwardedFor) {
        org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();
        headers.setContentType(org.springframework.http.MediaType.APPLICATION_JSON);
        headers.set("X-Forwarded-For", forwardedFor);
        return rest.exchange("/api/public/password-reset", org.springframework.http.HttpMethod.POST,
                new org.springframework.http.HttpEntity<>(Map.of("emailOrUsername", "nadie@mail.com"), headers), MAP);
    }

    /** The link as the person gets it (the e-mail sent, not the stored copy). */
    private String linkToken(String to) {
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE to_address = ? AND type = 'PASSWORD_RESET'", to)).isPositive();
        Matcher m = Pattern.compile("/restablecer/([A-Za-z0-9_-]+)").matcher(lastSentEmail(to));
        assertThat(m.find()).isTrue();
        return m.group(1);
    }
}
