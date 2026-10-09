package com.adrifit.backend.diet.dto;

import java.math.BigDecimal;

/**
 * Totals of one day of a diet, added up in the database (sum of its foods, as {@code DietDayResponse}),
 * without loading its meals and foods. Macros are null when no food of the day has them.
 */
public record DietDayTotals(
        Integer dayNumber,
        String name,
        Long mealCount,
        BigDecimal calories,
        BigDecimal protein,
        BigDecimal carbs,
        BigDecimal fat
) {}
