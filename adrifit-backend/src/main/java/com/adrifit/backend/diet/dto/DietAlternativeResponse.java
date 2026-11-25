package com.adrifit.backend.diet.dto;

import java.math.BigDecimal;

/** An alternative to a diet food, with its own kcal and macros (not counted in the totals). */
public record DietAlternativeResponse(
        Long id,
        String alternativeName,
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
        Integer orderIndex
) {}
