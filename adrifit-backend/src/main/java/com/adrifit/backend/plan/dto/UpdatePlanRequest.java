package com.adrifit.backend.plan.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

public record UpdatePlanRequest(
        @NotBlank(message = "Indica el nombre")
        @Size(max = 100, message = "El nombre no puede superar los 100 caracteres")
        String name,

        @Size(max = 1000, message = "La descripción no puede superar los 1000 caracteres")
        String description,

        @NotNull(message = "El precio mensual es obligatorio")
        @PositiveOrZero(message = "El precio debe ser cero o positivo")
        BigDecimal monthlyPrice,

        @PositiveOrZero(message = "El precio debe ser cero o positivo")
        BigDecimal quarterlyPrice,

        @PositiveOrZero(message = "El precio debe ser cero o positivo")
        BigDecimal semiannualPrice,

        @PositiveOrZero(message = "El precio debe ser cero o positivo")
        BigDecimal annualPrice,

        @Size(max = 10000, message = "Demasiado texto en las características")
        String features,

        @NotNull(message = "Indica cada cuántos días hay revisión")
        @Min(value = 1, message = "La revisión debe ser como mínimo cada 1 día")
        Integer reviewFrequencyDays,

        boolean messagingEnabled,
        boolean analyticsEnabled,
        boolean pdfExportEnabled,
        boolean prioritySupport,
        boolean active,
        boolean bodyMeasurements
) {
}
