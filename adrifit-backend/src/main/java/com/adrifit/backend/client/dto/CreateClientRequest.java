package com.adrifit.backend.client.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import java.time.LocalDate;

public record CreateClientRequest(
        @NotBlank(message = "Indica el nombre")
        String firstName,

        @NotBlank(message = "Indica los apellidos")
        String lastName,

        @NotBlank(message = "Indica el teléfono")
        String phone,

        @NotNull(message = "Indica la fecha de nacimiento")
        @Past(message = "La fecha de nacimiento tiene que ser anterior a hoy")
        LocalDate birthDate,

        @NotBlank(message = "Indica el objetivo")
        String objective,

        @NotBlank(message = "Indica el email")
        @Email(message = "El email no es válido")
        String email,

        @NotNull(message = "Elige un plan")
        Long planId,

        /* Optional: defaults to the authenticated trainer. */
        Long trainerId,

        /* Optional: defaults to MONTHLY. */
        com.adrifit.backend.plan.domain.BillingPeriod billingPeriod,

        /* Optional special conditions: price per billing period instead of the plan price. */
        @jakarta.validation.constraints.DecimalMin(value = "0.0", message = "El precio especial no puede ser negativo")
        java.math.BigDecimal customPrice,

        @jakarta.validation.constraints.Size(max = 200)
        String customPriceNote,

        String notes,

        /*
         * Initial questionnaire emailed to the client (manual creation can't skip it). Null only for
         * clients accepted from a request, who already answered one.
         */
        @NotBlank(message = "Elige el cuestionario que le envías")
        @jakarta.validation.constraints.Pattern(regexp = "[A-Z0-9_]{1,20}", message = "Cuestionario no válido")
        String questionnaireTemplate,

        /* MUJER | HOMBRE | OTRO (optional): body measurements and the Premium questionnaire depend on it. */
        @jakarta.validation.constraints.Pattern(regexp = "MUJER|HOMBRE|OTRO", message = "Sexo no válido")
        String sex
) {
}
