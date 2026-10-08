package com.adrifit.backend.food.dto;

import java.math.BigDecimal;
import java.util.List;

/**
 * Macros from the food catalog for each requested food. {@code status}: OK · NOT_FOUND (no product
 * with a complete label for that name) · NO_QUANTITY · UNIT (the unit can't be turned into grams).
 * When found, {@code food} is the product used (values per 100 g) and {@code unitGrams} the weight
 * of one unit, if known.
 */
public record FoodMacrosResponse(List<Item> items, int calculated) {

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
