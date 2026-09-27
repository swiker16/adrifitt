package com.adrifit.backend.food.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;

/**
 * Foods to calculate. Each item is identified by {@code foodId} or, if absent, by its name
 * (case and accents are ignored).
 */
public record MacroCalcRequest(@NotNull @Size(max = 500) List<@Valid @NotNull Item> items) {

    public record Item(Long foodId, @Size(max = 200) String foodName, BigDecimal quantity, @Size(max = 50) String unit) {
    }
}
