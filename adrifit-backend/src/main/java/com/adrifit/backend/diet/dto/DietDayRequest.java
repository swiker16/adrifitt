package com.adrifit.backend.diet.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

/** A day of a diet; the four targets are optional (null = no target). */
public record DietDayRequest(
        Long id,
        @NotBlank(message = "Ponle nombre a cada día de la dieta") @Size(max = 200) String name,
        Integer dayNumber,
        @Size(max = 1000, message = "La nota del día admite como máximo 1000 caracteres") String notes,
        Integer orderIndex,
        @Min(value = 0, message = "El objetivo de kcal del día no puede ser negativo")
        @Max(value = 20000, message = "El objetivo de kcal del día es de 20000 como máximo") Integer targetKcal,
        @Min(value = 0, message = "El objetivo de proteína del día no puede ser negativo")
        @Max(value = 2000, message = "El objetivo de proteína del día es de 2000 g como máximo") Integer targetProteinG,
        @Min(value = 0, message = "El objetivo de hidratos del día no puede ser negativo")
        @Max(value = 2000, message = "El objetivo de hidratos del día es de 2000 g como máximo") Integer targetCarbsG,
        @Min(value = 0, message = "El objetivo de grasas del día no puede ser negativo")
        @Max(value = 2000, message = "El objetivo de grasas del día es de 2000 g como máximo") Integer targetFatG,
        List<@jakarta.validation.Valid DietMealRequest> meals
) {}
