package com.adrifit.backend.email;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.adrifit.backend.support.AbstractIntegrationTest;
import db.migration.V20__hide_links_in_stored_emails;
import java.sql.Connection;
import javax.sql.DataSource;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** Migration V20 cleans the copies stored before: links that let someone in and temporary passwords go, the rest stays. */
class V20HideLinksInStoredEmailsIT extends AbstractIntegrationTest {

    @Autowired
    private DataSource dataSource;

    @Test
    void storedEmailsLoseTheirTokenLinksAndTemporaryPasswords() throws Exception {
        long reset = insert("PASSWORD_RESET", "<p>Hola</p><p><a href=\"http://localhost:4200/restablecer/abcDEF_123-x\" "
                + "style=\"color:#fff\">Elegir una contrase&ntilde;a nueva</a></p>");
        long welcome = insert("WELCOME", "<div>Usuario: <strong>ana</strong><br>Contraseña temporal: <strong>Xy7kPq2mZt</strong></div>"
                + "<p><a href=\"http://localhost:4200/login\">Entrar en mi área</a></p>");
        long invite = insert("QUESTIONNAIRE_INVITE", "<a href=\"https://app.adrifitt.es/cuestionario/q1\">Rellenar el cuestionario</a>");
        String plain = "<p>Hola Ana, tu pago está pendiente.</p>";
        long other = insert("CUSTOM", plain);

        try (Connection c = dataSource.getConnection()) {
            Context context = mock(Context.class);
            when(context.getConnection()).thenReturn(c);
            new V20__hide_links_in_stored_emails().migrate(context);
        }

        assertThat(body(reset)).doesNotContain("abcDEF_123-x", "/restablecer/")
                .contains("<p>Hola</p>", "Elegir una contrase&ntilde;a nueva: [enlace oculto]");
        assertThat(body(welcome)).doesNotContain("Xy7kPq2mZt").contains("[contraseña oculta]", "Usuario: <strong>ana</strong>",
                "href=\"http://localhost:4200/login\"");
        assertThat(body(invite)).isEqualTo("<span style=\"color:#6B7280\">Rellenar el cuestionario: [enlace oculto]</span>");
        assertThat(body(other)).isEqualTo(plain);
    }

    private long insert(String type, String html) {
        jdbc.update("INSERT INTO email_messages (to_address, subject, html_body, type, status, mode, created_at, sandbox) "
                + "VALUES ('ana@mail.com', 'Asunto', ?, ?, 'TEST_CAPTURED', 'test', CURRENT_TIMESTAMP, FALSE)", html, type);
        return count("SELECT MAX(id) FROM email_messages");
    }

    private String body(long id) {
        return jdbc.queryForObject("SELECT html_body FROM email_messages WHERE id = ?", String.class, id);
    }
}
