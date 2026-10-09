package com.adrifit.backend.lead.questionnaire;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** Health questions are answered "No" or "Sí: …"; nothing has to be guessed from the words. */
class HealthAnswerTest {

    @Test
    void noRaisesNothing_yesWithDetailDoes() {
        assertThat(QuestionnaireSupport.healthIssue("No")).isFalse();
        assertThat(QuestionnaireSupport.healthIssue(" no ")).isFalse();
        assertThat(QuestionnaireSupport.healthIssue("")).isFalse();
        assertThat(QuestionnaireSupport.healthIssue(null)).isFalse();
        assertThat(QuestionnaireSupport.healthIssue("Sí: asma")).isTrue();
        assertThat(QuestionnaireSupport.healthIssue("si, rodilla")).isTrue();
    }

    @Test
    void saysYes_ignoresAccentsAndCase_butNotWordsThatStartWithSi() {
        assertThat(QuestionnaireSupport.saysYes("Sí")).isTrue();
        assertThat(QuestionnaireSupport.saysYes("SI: lumbar")).isTrue();
        assertThat(QuestionnaireSupport.saysYes("Sin problemas")).isFalse();
        assertThat(QuestionnaireSupport.saysYes("No")).isFalse();
    }

    @Test
    void yesDetail_isWhatComesAfterTheYes() {
        assertThat(QuestionnaireSupport.yesDetail("Sí: rotura de menisco")).isEqualTo("rotura de menisco");
        assertThat(QuestionnaireSupport.yesDetail("Si,  asma ")).isEqualTo("asma");
        assertThat(QuestionnaireSupport.yesDetail("Sí")).isEmpty();
        assertThat(QuestionnaireSupport.yesDetail("Sí:  ")).isEmpty();
    }
}
