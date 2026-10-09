package com.adrifit.backend.lead.dto;

import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.plan.domain.BillingPeriod;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;

public final class LeadDtos {

    private LeadDtos() {
    }

    /** Public "Quiero empezar" form. {@code website} is a honeypot: humans never fill it. */
    public record ContactRequest(
            @NotBlank(message = "Escribe tu nombre") @Size(max = 100) String firstName,
            @NotBlank(message = "Escribe tus apellidos") @Size(max = 100) String lastName,
            @NotBlank(message = "Escribe tu email") @Email(message = "El email no es válido") @Size(max = 320) String email,
            @Size(max = 30) String phone,
            @NotBlank(message = "Cuéntanos brevemente tu objetivo")
            @Size(min = 10, max = 1500, message = "Cuéntanos tu objetivo en al menos 10 caracteres")
            String objective,
            Long planId,
            @AssertTrue(message = "Debes aceptar la política de privacidad") boolean consent,
            String website,
            /** MUJER | HOMBRE | OTRO: chooses the Premium questionnaire (women / men). */
            @jakarta.validation.constraints.NotBlank(message = "Indica tu sexo")
            @jakarta.validation.constraints.Pattern(regexp = "MUJER|HOMBRE|OTRO", message = "Indica tu sexo")
            String sex
    ) {
    }

    public record LeadSummary(
            Long id,
            String firstName,
            String lastName,
            String email,
            String phone,
            String objective,
            Long preferredPlanId,
            String preferredPlanName,
            LeadStatus status,
            Instant createdAt,
            Instant questionnaireSentAt,
            Instant questionnaireCompletedAt,
            Instant decidedAt,
            Long clientId,
            /** Health warning in the questionnaire (injuries or medical conditions). */
            boolean healthFlag,
            /** Until when the questionnaire link works (null if none was sent). */
            Instant questionnaireExpiresAt,
            /** Waiting for the questionnaire but the link has expired (the trainer should resend it). */
            boolean questionnaireExpired
    ) {
    }

    public record LeadDetail(
            LeadSummary lead,
            /** Answered questionnaire ready to read (null until answered). */
            QuestionnaireView questionnaire,
            /** Sex given in the contact form. */
            String sex,
            /** Questionnaire sent (BASICO | PREMIUM_MUJER | PREMIUM_HOMBRE), or null. */
            String questionnaireTemplate,
            /** The questionnaire that fits the preferred plan and sex (default when sending). */
            String suggestedTemplate,
            boolean questionnaireExpired,
            Instant questionnaireExpiresAt,
            String trainerNote,
            String decisionMessage,
            /** Accepted but the person has not activated the account yet. */
            boolean activationPending
    ) {
    }

    public record LeadCounts(long newRequests, long questionnaireSent, long toReview, long accepted, long rejected) {
    }

    /** Optional personal message included in the email sent with a decision. */
    public record DecisionRequest(@Size(max = 2000) String message) {
    }

    public record NoteRequest(@Size(max = 2000) String note) {
    }

    /** Send the questionnaire: which one (null = the suggested one) and an optional message. */
    public record SendQuestionnaireRequest(
            @jakarta.validation.constraints.Pattern(regexp = "[A-Z0-9_]{1,20}", message = "Cuestionario no válido") String template,
            @Size(max = 2000) String message) {
    }

    public record ApproveRequest(
            @NotNull(message = "Elige el plan") Long planId,
            BillingPeriod billingPeriod,
            @DecimalMin(value = "0.0", message = "El precio especial no puede ser negativo") BigDecimal customPrice,
            @Size(max = 200) String customPriceNote,
            @Size(max = 2000) String message
    ) {
    }

    /** What the public questionnaire page needs to know about the link. */
    public record QuestionnaireInfo(
            String firstName,
            /** OPEN, EXPIRED, COMPLETED or CLOSED (accepted/rejected/invalid). */
            String state,
            Instant expiresAt,
            Long preferredPlanId,
            String lastName,
            /** Questions to answer (null when the link is not open). */
            com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template template,
            /** Questionnaire of someone who is already a client: no plan to choose at the end. */
            boolean forClient
    ) {
    }

    /** Send (or send again) the initial questionnaire to an existing client. */
    public record ClientQuestionnaireRequest(
            @jakarta.validation.constraints.NotBlank(message = "Elige el cuestionario")
            @jakarta.validation.constraints.Pattern(regexp = "[A-Z0-9_]{1,20}", message = "Cuestionario no válido") String template,
            @jakarta.validation.constraints.Pattern(regexp = "MUJER|HOMBRE|OTRO", message = "Sexo no válido") String sex) {
    }

    /**
     * Initial questionnaire of a client, for his file: NONE (never sent), SENT (waiting for the answers),
     * EXPIRED (sent, link out of date) or COMPLETED.
     */
    public record ClientQuestionnaireStatus(String state, String template, Instant sentAt, Instant expiresAt,
                                            Instant completedAt, boolean healthFlag) {
    }

    /** Link the client opens from the app to answer his pending questionnaire. */
    public record QuestionnaireLink(String path) {
    }

    /** What the "Activar cuenta" page shows before the person chooses a password. */
    public record ActivationInfo(
            String firstName,
            String username,
            String email,
            /** Plan of the active subscription ("Tu entrenador · plan Premium"), or null. */
            String planName,
            /** MUJER | HOMBRE | OTRO, or null: "¡Bienvenida!" / "¡Bienvenido!" / "¡Bienvenido/a!". */
            String sex,
            /** Personal message the trainer wrote when accepting the request (also in the e-mail), or null. */
            String welcomeMessage
    ) {
    }

    public record ActivateRequest(
            @NotBlank @Size(min = 8, max = 100, message = "La contraseña debe tener al menos 8 caracteres") String password
    ) {
    }
}
