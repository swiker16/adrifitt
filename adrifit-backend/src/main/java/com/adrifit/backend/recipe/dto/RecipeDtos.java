package com.adrifit.backend.recipe.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public final class RecipeDtos {

    private RecipeDtos() {
    }

    /** The whole recipe as the editor sends it (ingredients and steps replace the saved ones). */
    public record RecipeRequest(
            @NotBlank(message = "Ponle nombre a la receta") @Size(max = 200, message = "Nombre demasiado largo") String name,
            @Size(max = 1000, message = "La descripción es demasiado larga") String description,
            @Size(max = 50, message = "La categoría es demasiado larga") String category,
            @Min(value = 1, message = "Al menos 1 ración") @Max(value = 50, message = "Máximo 50 raciones") Integer servings,
            @Min(value = 0, message = "Tiempo no válido") @Max(value = 1440, message = "Tiempo no válido") Integer prepMinutes,
            @Size(max = 40, message = "Máximo 40 pasos") List<@Size(max = 1000, message = "Un paso es demasiado largo") String> steps,
            @Size(max = 60, message = "Máximo 60 ingredientes") List<@Valid RecipeIngredientRequest> ingredients) {
    }

    public record RecipeIngredientRequest(
            @NotBlank(message = "Ponle nombre al ingrediente") @Size(max = 200) String foodName,
            @Size(max = 200) String brand,
            @Size(max = 200) String supermarket,
            @DecimalMin(value = "0", message = "Cantidad no válida") BigDecimal quantity,
            @Size(max = 50) String unit,
            @DecimalMin("0") BigDecimal calories,
            @DecimalMin("0") BigDecimal proteinGrams,
            @DecimalMin("0") BigDecimal carbsGrams,
            @DecimalMin("0") BigDecimal fatGrams) {
    }

    public record RecipeIngredientResponse(
            Long id,
            String foodName,
            String brand,
            String supermarket,
            BigDecimal quantity,
            String unit,
            BigDecimal calories,
            BigDecimal proteinGrams,
            BigDecimal carbsGrams,
            BigDecimal fatGrams,
            Integer orderIndex) {
    }

    /** Kcal and grams of protein, carbs and fat (of the whole recipe or of one serving). */
    public record RecipeMacros(BigDecimal calories, BigDecimal protein, BigDecimal carbs, BigDecimal fat) {
    }

    /**
     * A whole recipe. {@code perServing} is what one serving has (the whole recipe divided by the servings);
     * {@code photoUrl} is a relative API path fetched with the Authorization header, null without photo.
     */
    public record RecipeResponse(
            Long id,
            String name,
            String description,
            String category,
            Integer servings,
            Integer prepMinutes,
            List<String> steps,
            String photoUrl,
            List<RecipeIngredientResponse> ingredients,
            RecipeMacros total,
            RecipeMacros perServing,
            Instant createdAt,
            Instant updatedAt) {
    }

    /** A card of the library: {@code dietCount} = diets that suggest it in some meal. */
    public record RecipeSummaryResponse(
            Long id,
            String name,
            String description,
            String category,
            Integer servings,
            Integer prepMinutes,
            String photoUrl,
            int ingredientCount,
            RecipeMacros perServing,
            long dietCount,
            Instant createdAt,
            Instant updatedAt) {
    }

    /** Recipe saved, with the ingredients whose macros could not be calculated from the food catalog. */
    public record RecipeSaveResponse(RecipeResponse recipe, List<String> missingMacros) {
    }
}
