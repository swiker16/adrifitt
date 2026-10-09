package com.adrifit.backend.workout.dto;

import java.time.Instant;

/** A client who has the routine as the active one right now (trainer's routine detail, "La usan ahora"). */
public record WorkoutClientResponse(
        Long clientId,
        String firstName,
        String lastName,
        Instant assignedAt
) {}
