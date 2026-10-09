package com.adrifit.backend.diet.dto;

import java.time.Instant;
import java.time.LocalDate;

/** A client who follows the diet right now (trainer's diet detail, "La siguen ahora"). */
public record DietClientResponse(
        Long clientId,
        String firstName,
        String lastName,
        LocalDate startDate,
        Instant assignedAt
) {}
