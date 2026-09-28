package com.adrifit.backend.lead.dto;

import com.adrifit.backend.plan.domain.BillingPeriod;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Map;

/**
 * Initial questionnaire answered by a prospective client (stored as JSON on the lead).
 *
 * <p>Common fields for every questionnaire plus the answers of the template the trainer sent
 * ({@code answers}: question id → text, {@code measurements}: zone → cm). See
 * {@link com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates}.
 */
public record Questionnaire(
        /** BASICO | PREMIUM_MUJER | PREMIUM_HOMBRE (set by the server). */
        String template,
        @NotNull(message = "Indica tu fecha de nacimiento") @Past(message = "La fecha de nacimiento no es válida")
        LocalDate birthDate,
        @Pattern(regexp = "MUJER|HOMBRE|OTRO", message = "Indica tu sexo")
        String sex,
        @NotNull(message = "Indica tu altura") @DecimalMin(value = "100", message = "Altura en cm (100-250)") @DecimalMax(value = "250", message = "Altura en cm (100-250)")
        BigDecimal heightCm,
        @NotNull(message = "Indica tu peso") @DecimalMin(value = "30", message = "Peso en kg (30-300)") @DecimalMax(value = "300", message = "Peso en kg (30-300)")
        BigDecimal weightKg,
        Map<String, String> answers,
        Map<String, BigDecimal> measurements,
        Long planId,
        BillingPeriod billingPeriod,
        /** Explicit consent to process health data (GDPR art. 9). */
        @AssertTrue(message = "Necesitamos tu consentimiento para tratar tus datos de salud")
        boolean healthConsent,
        /** Copy of the questionnaire as it was answered (set by the server; later edits don't change it). */
        com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template form
) {
}
