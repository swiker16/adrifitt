package com.adrifit.backend.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.email.service.EmailSecrets;
import com.adrifit.backend.email.service.EmailTemplates;
import java.math.BigDecimal;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** The stored copy of an e-mail never keeps a link that lets someone in, nor a temporary password. */
class EmailSecretsTest {

    private final EmailTemplates templates = new EmailTemplates("https://app.adrifitt.es/");

    @Test
    void tokenLinksOfEveryTemplateAreHidden_andTheRestStays() {
        String reset = templates.passwordResetLink("Ana", "ana", templates.link("/restablecer/Tok_en-1"));
        String activation = templates.accountActivation("Ana", "ana", "Premium", templates.link("/activar/ACT123"),
                LocalDate.of(2026, 10, 20), "Empezamos el lunes");
        String questionnaire = templates.questionnaireInvite("Ana", templates.link("/cuestionario/q-9_x"),
                LocalDate.of(2026, 10, 20), null);

        assertThat(EmailSecrets.hide(reset)).doesNotContain("Tok_en-1", "/restablecer/")
                .contains("Elegir una contrase&ntilde;a nueva: [enlace oculto]", "Hola Ana", "caduca en 1 hora");
        assertThat(EmailSecrets.hide(activation)).doesNotContain("ACT123", "/activar/")
                .contains("Activar mi cuenta: [enlace oculto]", "Empezamos el lunes", "Premium")
                // Links without a token stay.
                .contains("href=\"https://app.adrifitt.es/app\"");
        assertThat(EmailSecrets.hide(questionnaire)).doesNotContain("q-9_x", "/cuestionario/")
                .contains("Rellenar el cuestionario: [enlace oculto]");

        assertThat(EmailSecrets.links(reset)).containsExactly("https://app.adrifitt.es/restablecer/Tok_en-1");
        assertThat(EmailSecrets.links(activation)).containsExactly("https://app.adrifitt.es/activar/ACT123");
    }

    @Test
    void temporaryPasswordsAreHidden() {
        String welcome = templates.welcome("Ana", "anaperez", "Xy7kPq2mZt", "Premium");
        String reset = templates.passwordReset("Ana", "anaperez", "Qw3rTy9uIo");

        assertThat(EmailSecrets.hide(welcome)).doesNotContain("Xy7kPq2mZt")
                .contains("Contraseña temporal: <strong>[contraseña oculta]</strong>", "Usuario: <strong>anaperez</strong>");
        assertThat(EmailSecrets.hide(reset)).doesNotContain("Qw3rTy9uIo")
                .contains("Nueva contraseña temporal: <strong>[contraseña oculta]</strong>");
    }

    @Test
    void emailsWithoutSecretsAreStoredAsTheyAre() {
        String due = templates.paymentDue("Ana", "Plan Premium", new BigDecimal("143.00"), LocalDate.of(2026, 10, 1));
        String custom = templates.custom("Ana", "Mira /activar en la app (sin enlace)");

        assertThat(EmailSecrets.hide(due)).isEqualTo(due);
        assertThat(EmailSecrets.hide(custom)).isEqualTo(custom);
        assertThat(EmailSecrets.hide(null)).isNull();
        assertThat(EmailSecrets.links(due)).isEmpty();
    }
}
