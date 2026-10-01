package com.adrifit.backend.report.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

public record CreateWeeklyReportRequest(
        @NotNull(message = "Indica el peso")
        @DecimalMin(value = "20.0", message = "El peso debe ser al menos 20 kg")
        @DecimalMax(value = "400.0", message = "El peso debe ser como máximo 400 kg")
        BigDecimal weight,

        @DecimalMin(value = "20.0", message = "La cintura debe ser al menos 20 cm")
        @DecimalMax(value = "300.0", message = "La cintura debe ser como máximo 300 cm")
        BigDecimal waist,

        @DecimalMin(value = "1.0", message = "La grasa corporal debe ser al menos 1%")
        @DecimalMax(value = "70.0", message = "La grasa corporal debe ser como máximo 70%")
        BigDecimal bodyFat,

        @Min(value = 1, message = "El nivel de energía debe estar entre 1 y 10")
        @Max(value = 10, message = "El nivel de energía debe estar entre 1 y 10")
        Integer energyLevel,

        @Min(value = 0, message = "La adherencia a la dieta debe estar entre 0 y 100")
        @Max(value = 100, message = "La adherencia a la dieta debe estar entre 0 y 100")
        Integer dietAdherence,

        @Min(value = 0, message = "La adherencia al entrenamiento debe estar entre 0 y 100")
        @Max(value = 100, message = "La adherencia al entrenamiento debe estar entre 0 y 100")
        Integer trainingAdherence,

        @Size(max = 1000, message = "Los comentarios no pueden superar los 1000 caracteres")
        String comments
) {
}
