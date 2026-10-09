package com.adrifit.backend.workout.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.List;

/**
 * A routine as the editor saves it. {@code level} (BEGINNER, INTERMEDIATE, ADVANCED) and
 * {@code durationWeeks} are optional: without them the routine has no level or duration.
 */
public record CreateWorkoutRequest(
        @NotBlank String name,
        String description,
        String objective,
        Integer daysPerWeek,
        @Pattern(regexp = "BEGINNER|INTERMEDIATE|ADVANCED", message = "El nivel debe ser Principiante, Intermedio o Avanzado")
        String level,
        @Min(value = 1, message = "La duración debe ser de 1 a 52 semanas")
        @Max(value = 52, message = "La duración debe ser de 1 a 52 semanas")
        Integer durationWeeks,
        @Valid List<WorkoutExerciseRequest> exercises
) {}
