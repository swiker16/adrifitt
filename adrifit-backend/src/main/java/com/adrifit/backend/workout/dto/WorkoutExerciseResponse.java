package com.adrifit.backend.workout.dto;

import java.util.List;

/**
 * An exercise of a routine. {@code blocks} is never empty: exercises saved without blocks get them
 * derived from the legacy fields (warm-up + normal series), which are always filled in.
 */
public record WorkoutExerciseResponse(
        Long id,
        String exerciseName,
        Integer sets,
        Integer reps,
        Integer rir,
        Integer restSeconds,
        String notes,
        Integer orderIndex,
        Integer dayNumber,
        String dayName,
        String warmUpSets,
        String approxReps,
        String muscleGroup,
        List<ExerciseBlock> blocks,
        /* Trainer's demonstration of this exercise (null: none). Only id and length: nothing is loaded until played. */
        com.adrifit.backend.video.dto.ExerciseVideoDtos.DemoVideoRef demoVideo
) {}
