package com.adrifit.backend.food.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;

/** Values per 100 g (100 ml), as printed on the nutrition label. */
public record FoodRequest(
        @NotBlank @Size(max = 200) String name,
        @Size(max = 120) String brand,
        @Size(max = 60) String category,
        @NotNull @DecimalMin("0") @DecimalMax("900") BigDecimal kcal,
        @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal protein,
        @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal carbs,
        @NotNull @DecimalMin("0") @DecimalMax("100") BigDecimal fat,
        @DecimalMin("0") @DecimalMax("100") BigDecimal fiber,
        @DecimalMin(value = "0", inclusive = false) @DecimalMax("5000") BigDecimal unitGrams,
        @Pattern(regexp = "\\d{6,32}", message = "El código de barras solo lleva números") String barcode
) {}
