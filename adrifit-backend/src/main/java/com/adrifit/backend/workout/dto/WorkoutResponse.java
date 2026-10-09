package com.adrifit.backend.workout.dto;

import com.adrifit.backend.common.library.AssignedClient;
import com.adrifit.backend.workout.domain.WorkoutLevel;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;

public record WorkoutResponse(
        Long id,
        String name,
        String description,
        String objective,
        Integer daysPerWeek,
        WorkoutLevel level,
        Integer durationWeeks,
        Instant createdAt,
        Instant updatedAt,
        List<WorkoutExerciseResponse> exercises,
        /* Trainer's library only (GET /api/workouts): the first clients with it active (newest first, at most
           3) and how many in total. Left out of the JSON elsewhere: a client never gets other clients' initials. */
        @JsonInclude(JsonInclude.Include.NON_NULL)
        List<AssignedClient> assignedClients,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        Integer assignedCount
) {}
