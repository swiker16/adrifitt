package com.adrifit.backend.food.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * Macros from USDA for each requested food. {@code status}: OK · NOT_FOUND (USDA has no match for
 * that name) · NO_QUANTITY · UNIT (the unit can't be turned into grams). When found, {@code food}
 * carries the USDA values per 100 g and {@code unitGrams} the weight of one unit (if known).
 */
public record UsdaMacrosResponse(List<Item> items, int calculated) {

    public record Item(
            int index,
            String status,
            FoodResponse food,
            BigDecimal unitGrams,
            BigDecimal calories,
            BigDecimal protein,
            BigDecimal carbs,
            BigDecimal fat
    ) {
    }
}
