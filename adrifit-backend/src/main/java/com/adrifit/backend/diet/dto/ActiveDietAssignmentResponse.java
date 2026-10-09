package com.adrifit.backend.diet.dto;

import java.time.LocalDate;

/**
 * The active diet of one client, without the diet itself: the client picker of the diet detail says who
 * has none, who already follows that diet and whose diet would be replaced.
 */
public record ActiveDietAssignmentResponse(
        Long clientId,
        Long dietId,
        String dietName,
        LocalDate startDate
) {}
