package com.adrifit.backend.diet.dto;

import java.math.BigDecimal;
import java.util.List;

/** A diet food; {@code brand} and {@code supermarket} come from the catalog product it was picked from. */
public record DietFoodResponse(
        Long id,
        String foodName,
        String brand,
        String supermarket,
        BigDecimal quantity,
        String unit,
        /* Weight of one unit for counted units ("ud", "rebanada"…); null otherwise or when not known. */
        BigDecimal unitGrams,
        BigDecimal calories,
        BigDecimal proteinGrams,
        BigDecimal carbsGrams,
        BigDecimal fatGrams,
        String notes,
        Integer orderIndex,
        List<DietAlternativeResponse> alternatives
) {}
