package com.adrifit.backend.food.dto;

import java.math.BigDecimal;

/**
 * A product from Open Food Facts with its label values per 100 g (100 ml for drinks). Nothing is
 * stored: the diet copies the macros for the chosen quantity into the diet food.
 */
public record FoodResponse(
        /** Barcode (Open Food Facts product code). */
        String code,
        String name,
        String brand,
        BigDecimal kcal,
        BigDecimal protein,
        BigDecimal carbs,
        BigDecimal fat,
        BigDecimal fiber
) {}
