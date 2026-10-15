package com.adrifit.backend.food.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;

public final class TrainerFoodDtos {

    private TrainerFoodDtos() {
    }

    /** A food of the trainer's library as the form sends it; values per 100 g. */
    public record TrainerFoodRequest(
            @NotBlank(message = "Ponle nombre al alimento") @Size(max = 200, message = "Nombre demasiado largo") String name,
            @Size(max = 200, message = "Marca demasiado larga") String brand,
            @Size(max = 200, message = "Supermercado demasiado largo") String supermarket,
            @Size(max = 100, message = "Formato demasiado largo") String quantity,
            @NotNull(message = "Escribe las kcal por 100 g") @DecimalMin(value = "0", message = "Kcal no válidas")
            @DecimalMax(value = "900", message = "Más de 900 kcal por 100 g no es posible") BigDecimal kcal,
            @NotNull(message = "Escribe las proteínas por 100 g") @DecimalMin(value = "0", message = "Proteínas no válidas")
            @DecimalMax(value = "100", message = "Más de 100 g por 100 g no es posible") BigDecimal protein,
            @NotNull(message = "Escribe los hidratos por 100 g") @DecimalMin(value = "0", message = "Hidratos no válidos")
            @DecimalMax(value = "100", message = "Más de 100 g por 100 g no es posible") BigDecimal carbs,
            @NotNull(message = "Escribe las grasas por 100 g") @DecimalMin(value = "0", message = "Grasas no válidas")
            @DecimalMax(value = "100", message = "Más de 100 g por 100 g no es posible") BigDecimal fat,
            @DecimalMin(value = "0.1", message = "Peso por unidad no válido")
            @DecimalMax(value = "5000", message = "Peso por unidad no válido") BigDecimal unitGrams,
            /** On create: the Open Food Facts product this food corrects (ignored on update). */
            Long replacesFoodId) {
    }

    public record TrainerFoodResponse(
            Long id,
            String name,
            String brand,
            String supermarket,
            String quantity,
            BigDecimal kcal,
            BigDecimal protein,
            BigDecimal carbs,
            BigDecimal fat,
            BigDecimal unitGrams,
            Long replacesFoodId,
            Instant createdAt,
            Instant updatedAt) {
    }
}
