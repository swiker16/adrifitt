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
        BigDecimal calories,
        BigDecimal proteinGrams,
        BigDecimal carbsGrams,
        BigDecimal fatGrams,
        @Size(max = 500) String notes,
        Integer orderIndex
) {}
