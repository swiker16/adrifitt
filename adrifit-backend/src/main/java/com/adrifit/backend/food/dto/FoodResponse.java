package com.adrifit.backend.food.dto;

import java.math.BigDecimal;

/**
 * A product of the local food catalog (Open Food Facts) or one of the trainer's own foods ({@code custom}),
 * with its label values per 100 g (100 ml for drinks). The diet copies the macros for the chosen quantity
 * into the diet food.
 */
public record FoodResponse(
        Long id,
        String name,
        String brand,
        /** Chains where it was seen ("Consum, Alcampo"); may be out of date. */
        String supermarket,
        /** Package size ("500 g"). */
        String quantity,
        BigDecimal kcal,
        BigDecimal protein,
        BigDecimal carbs,
        BigDecimal fat,
        /** The kcal don't match the macros on the label: check it on the package. */
        boolean needsReview,
        /** One of the trainer's own foods (library › Alimentos), not an Open Food Facts product. */
        boolean custom,
        /** Weight of one unit: the one the trainer wrote for his foods, the usual one for fruit, eggs… */
        BigDecimal unitGrams,
        /** One of his foods that corrects this Open Food Facts product (its id in the catalog). */
        Long replacesFoodId
) {

    /** An Open Food Facts product (or the median of several). */
    public static FoodResponse catalog(Long id, String name, String brand, String supermarket, String quantity, BigDecimal kcal,
                                       BigDecimal protein, BigDecimal carbs, BigDecimal fat, boolean needsReview) {
        return new FoodResponse(id, name, brand, supermarket, quantity, kcal, protein, carbs, fat, needsReview, false, null, null);
    }
}
