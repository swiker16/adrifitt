package com.adrifit.backend.diet.dto;

import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

public record DietAlternativeRequest(
        Long id,
        @Size(max = 200) String alternativeName,
        @Size(max = 200) String brand,
        @Size(max = 200) String supermarket,
        BigDecimal quantity,
        @Size(max = 50) String unit,
        /* Weight of one unit for counted units ("ud", "rebanada"…); ignored for grams, ml… */
        @jakarta.validation.constraints.DecimalMin(value = "0.1", message = "El peso por unidad va de 0,1 a 5000 g")
        @jakarta.validation.constraints.DecimalMax(value = "5000", message = "El peso por unidad va de 0,1 a 5000 g")
        BigDecimal unitGrams,
        BigDecimal calories,
        BigDecimal proteinGrams,
        BigDecimal carbsGrams,
        BigDecimal fatGrams,
        @Size(max = 500) String notes,
        Integer orderIndex
) {}
