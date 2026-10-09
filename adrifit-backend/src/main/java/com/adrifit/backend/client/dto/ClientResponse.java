package com.adrifit.backend.client.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

public record ClientResponse(
        Long id,
        Long userId,
        String username,
        String email,
        String firstName,
        String lastName,
        String phone,
        LocalDate birthDate,
        /** MUJER | HOMBRE | OTRO */
        String sex,
        String objective,
        String notes,
        /** Target weight in kg set by the trainer (null = none). */
        BigDecimal targetWeightKg,
        Long trainerId,
        String photoBase64,
        Instant createdAt
) {
}
