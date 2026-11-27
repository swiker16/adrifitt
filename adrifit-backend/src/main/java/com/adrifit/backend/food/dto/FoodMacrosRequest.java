package com.adrifit.backend.food.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/**
 * Diet foods and alternatives (as written in the diet) to look up in the food catalog. A long weekly
 * diet can have a few hundred rows; names are looked up once each.
 */
public record FoodMacrosRequest(@NotNull @Size(max = 2000) List<@Valid @NotNull Item> items) {

    /** {@code unitGrams}: weight of one unit given in the row (optional; wins over the usual one). */
    public record Item(@Size(max = 200) String foodName, BigDecimal quantity, @Size(max = 50) String unit, BigDecimal unitGrams) {
    }
}
