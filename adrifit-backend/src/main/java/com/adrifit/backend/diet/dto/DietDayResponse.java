package com.adrifit.backend.diet.dto;

import java.math.BigDecimal;
import java.util.List;

/** A day of a diet with its totals (main foods only) and its optional target. */
public record DietDayResponse(
        Long id,
        String name,
        Integer dayNumber,
        String notes,
        Integer orderIndex,
        List<DietMealResponse> meals,
        BigDecimal totalCalories,
        BigDecimal totalProtein,
        BigDecimal totalCarbs,
        BigDecimal totalFat,
        Integer mealCount,
        Integer targetKcal,
        Integer targetProteinG,
        Integer targetCarbsG,
        Integer targetFatG
) {}
