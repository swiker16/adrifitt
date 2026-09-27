package com.adrifit.backend.food.dto;

import java.math.BigDecimal;
import java.util.List;

public record MacroCalcResponse(
        List<Result> items,
        int calculated,
        BigDecimal totalCalories,
        BigDecimal totalProtein,
        BigDecimal totalCarbs,
        BigDecimal totalFat
) {

    /**
     * {@code status}: OK · NOT_FOUND (the food is not in the catalog) · NO_QUANTITY · UNIT (the
     * unit can't be converted to grams, e.g. "ud" of a food without unit weight).
     */
    public record Result(
            int index,
            String status,
            Long foodId,
            String catalogName,
            BigDecimal grams,
            BigDecimal calories,
            BigDecimal protein,
            BigDecimal carbs,
            BigDecimal fat,
            /** The catalog food used (values per 100 g), so the form can recalculate on its own. */
            FoodResponse food
    ) {
        public boolean ok() {
            return "OK".equals(status);
        }
    }
}
