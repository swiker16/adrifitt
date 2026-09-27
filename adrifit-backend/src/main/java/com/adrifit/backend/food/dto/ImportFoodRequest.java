package com.adrifit.backend.food.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * Food to add to the catalog from an external database: {@code USDA} with its FoodData Central id,
 * or {@code OPEN_FOOD_FACTS} with the product barcode.
 */
public record ImportFoodRequest(
        @NotNull Provider provider,
        @NotBlank @Pattern(regexp = "\\d{1,32}", message = "El identificador solo lleva números") String externalId
) {
    public enum Provider { USDA, OPEN_FOOD_FACTS }
}
