package com.adrifit.backend.client.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import java.math.BigDecimal;

/** Target weight of a client in kg; null removes it. */
public record TargetWeightRequest(
        @DecimalMin(value = "20", message = "El peso objetivo tiene que estar entre 20 y 400 kg")
        @DecimalMax(value = "400", message = "El peso objetivo tiene que estar entre 20 y 400 kg")
        BigDecimal targetWeightKg
) {
}
