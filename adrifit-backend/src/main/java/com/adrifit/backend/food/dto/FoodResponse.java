package com.adrifit.backend.food.dto;

import java.math.BigDecimal;

/**
 * A food from USDA FoodData Central, values per 100 g. Nothing is stored: the diet form copies the
 * macros for the chosen quantity into the diet food.
 */
public record FoodResponse(
        /** FoodData Central id. */
        String fdcId,
        /** Name as USDA writes it (in English). */
        String name,
        String category,
        BigDecimal kcal,
        BigDecimal protein,
        /** Available carbohydrates (USDA carbs "by difference" minus fibre), as on EU labels. */
        BigDecimal carbs,
        BigDecimal fat,
        BigDecimal fiber
) {}
