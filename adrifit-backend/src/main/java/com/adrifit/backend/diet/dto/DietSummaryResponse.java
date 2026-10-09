package com.adrifit.backend.diet.dto;

import com.adrifit.backend.common.library.AssignedClient;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * A diet of the trainer's library. {@code assignedClients}: the first clients following it (newest
 * assignment first, at most 3); {@code assignedCount}: how many follow it.
 */
public record DietSummaryResponse(
        Long id,
        String name,
        String description,
        String objective,
        Boolean active,
        Integer dayCount,
        BigDecimal avgCalories,
        Instant createdAt,
        Instant updatedAt,
        List<AssignedClient> assignedClients,
        Integer assignedCount
) {}
