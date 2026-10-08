package com.adrifit.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.common.security.JwtService;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** A new password (changed, reset by link or by the trainer) ends every session opened before it. */
class SessionInvalidationIT extends AbstractIntegrationTest {

    @Autowired
    private JwtService jwtService;

    private HttpStatus me(String token) {
        return HttpStatus.valueOf(get("/api/auth/me", token).getStatusCode().value());
    }

    @Test
    void changingThePassword_endsTheOtherSessions_andGivesThisDeviceANewOne() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        String phone = login("ana", "ana12345");
        String laptop = login("ana", "ana12345");
        assertThat(me(laptop)).isEqualTo(HttpStatus.OK);

        ResponseEntity<Map<String, Object>> changed = post("/api/auth/change-password",
                Map.of("currentPassword", "ana12345", "newPassword", "nuevaClave1"), phone);

        assertThat(changed.getStatusCode()).isEqualTo(HttpStatus.OK);
        String fresh = (String) changed.getBody().get("token");
        assertThat(changed.getBody()).containsEntry("username", "ana").containsEntry("mustChangePassword", false);
        assertThat(me(phone)).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me(laptop)).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me(fresh)).isEqualTo(HttpStatus.OK);
        assertThat(jwtService.parseClaims(fresh).get(JwtService.TOKEN_VERSION_CLAIM)).isEqualTo(1);
        assertThat(me(login("ana", "nuevaClave1"))).isEqualTo(HttpStatus.OK);
    }

    @Test
    void resettingThePasswordFromTheEmailLink_endsEverySession() {
        createClient(trainerToken(), "olvido", "olvido@mail.com", "vieja-clave-1");
        String stolen = login("olvido", "vieja-clave-1");

        post("/api/public/password-reset", Map.of("emailOrUsername", "olvido@mail.com"), null);
        Matcher link = Pattern.compile("/restablecer/([A-Za-z0-9_-]+)").matcher(lastSentEmail("olvido@mail.com"));
        assertThat(link.find()).isTrue();
        ResponseEntity<Map<String, Object>> reset = post("/api/public/password-reset/" + link.group(1),
                Map.of("password", "nueva-clave-1"), null);

        assertThat(reset.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(me(stolen)).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me((String) reset.getBody().get("token"))).isEqualTo(HttpStatus.OK);
    }

    @Test
    void aNewTemporaryPasswordFromTheTrainer_endsTheClientSessions() {
        String trainer = trainerToken();
        Long id = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");

        assertThat(post("/api/clients/" + id + "/reset-password", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);

        assertThat(me(client)).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me(trainer)).isEqualTo(HttpStatus.OK);   // only the client's sessions
    }

    @Test
    void tokensIssuedBeforeTheUpdate_keepWorking_untilThePasswordChanges() {
        Long clientId = createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        Long userId = jdbc.queryForObject("SELECT user_id FROM clients WHERE id = ?", Long.class, clientId);
        // As issued by the previous version: no "tv" claim.
        String legacy = jwtService.generateToken("ana", Map.of("role", "CLIENT", "userId", userId));
        assertThat(me(legacy)).isEqualTo(HttpStatus.OK);

        post("/api/auth/change-password", Map.of("currentPassword", "ana12345", "newPassword", "nuevaClave1"), legacy);

        assertThat(me(legacy)).isEqualTo(HttpStatus.UNAUTHORIZED);
    }
}
