package com.adrifit.backend.food.dto;

import com.adrifit.backend.food.domain.Food;
import com.adrifit.backend.food.domain.FoodSource;
import java.math.BigDecimal;

/** A catalog food (id set) or an external result (USDA / Open Food Facts) not imported yet (id null). */
public record FoodResponse(
        Long id,
        String name,
        String brand,
        String category,
        BigDecimal kcal,
        BigDecimal protein,
        BigDecimal carbs,
        BigDecimal fat,
        BigDecimal fiber,
        BigDecimal unitGrams,
        String barcode,
        FoodSource source,
        /** Id in the external database (USDA fdcId, Open Food Facts barcode); used to import a result. */
        String externalId
) {
    public static FoodResponse of(Food f) {
        return new FoodResponse(f.getId(), f.getName(), f.getBrand(), f.getCategory(), f.getKcal(), f.getProtein(),
                f.getCarbs(), f.getFat(), f.getFiber(), f.getUnitGrams(), f.getBarcode(), f.getSource(), f.getExternalId());
    }
}
