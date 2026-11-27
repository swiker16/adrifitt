package com.adrifit.backend.workout.mapper;

import com.adrifit.backend.common.library.TemplateAssignees;
import com.adrifit.backend.workout.domain.ClientWorkout;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.dto.ClientWorkoutResponse;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import com.adrifit.backend.workout.dto.WorkoutExerciseResponse;
import com.adrifit.backend.workout.dto.WorkoutResponse;
import com.adrifit.backend.workout.service.ExerciseBlocks;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Component
public class WorkoutMapper {

    private static final Logger log = LoggerFactory.getLogger(WorkoutMapper.class);
    private static final TypeReference<List<ExerciseBlock>> BLOCKS = new TypeReference<>() {
    };

    private final ObjectMapper json;
    private final com.adrifit.backend.video.service.ExerciseVideoService exerciseVideos;

    public WorkoutMapper(ObjectMapper json, @org.springframework.context.annotation.Lazy
                         com.adrifit.backend.video.service.ExerciseVideoService exerciseVideos) {
        this.json = json;
        this.exerciseVideos = exerciseVideos;
    }

    public WorkoutExerciseResponse toExerciseResponse(WorkoutExercise e) {
        return toExerciseResponse(e, java.util.Map.of());
    }

    /** {@code videos}: demonstration of each exercise by its key (ExerciseKeys), from {@code ExerciseVideoService.refsFor}. */
    public WorkoutExerciseResponse toExerciseResponse(WorkoutExercise e,
                                                      java.util.Map<String, com.adrifit.backend.video.dto.ExerciseVideoDtos.DemoVideoRef> videos) {
        return new WorkoutExerciseResponse(
                e.getId(),
                e.getExerciseName(),
                e.getSets(),
                e.getReps(),
                e.getRir(),
                e.getRestSeconds(),
                e.getNotes(),
                e.getOrderIndex(),
                e.getDayNumber(),
                e.getDayName(),
                e.getWarmUpSets(),
                e.getApproxReps(),
                e.getMuscleGroup(),
                blocks(e),
                videos.get(com.adrifit.backend.video.service.ExerciseKeys.of(e.getExerciseName()))
        );
    }

    /**
     * The exercise's blocks: the stored ones or, for exercises saved without blocks, derived from the
     * legacy columns. A broken stored value never breaks a read: it falls back to the derived ones.
     */
    public List<ExerciseBlock> blocks(WorkoutExercise e) {
        String stored = e.getBlocksJson();
        if (stored != null && !stored.isBlank()) {
            try {
                List<ExerciseBlock> blocks = json.readValue(stored, BLOCKS);
                if (blocks != null && !blocks.isEmpty() && blocks.stream().allMatch(b -> b != null && b.type() != null)) {
                    return blocks;
                }
                log.warn("Exercise {} has no usable blocks stored; showing them derived from its columns", e.getId());
            } catch (Exception ex) {
                log.warn("Exercise {} has unreadable blocks ({}); showing them derived from its columns", e.getId(), ex.getMessage());
            }
        }
        return ExerciseBlocks.fromLegacy(e);
    }

    /** Stores the blocks (only the fields of each type) and derives the legacy columns from them. */
    public void applyBlocks(WorkoutExercise e, List<ExerciseBlock> blocks) {
        List<ExerciseBlock> clean = blocks.stream().filter(Objects::nonNull).map(ExerciseBlocks::sanitize).toList();
        try {
            e.setBlocksJson(json.writeValueAsString(clean));
        } catch (Exception ex) {
            throw new IllegalStateException("Could not store the blocks of an exercise", ex);
        }
        ExerciseBlocks.deriveLegacyColumns(e, clean);
    }

    public WorkoutResponse toResponse(Workout w) {
        return toResponse(w, null);
    }

    /** With {@code assignees} (trainer's library) the response also says who has it active. */
    public WorkoutResponse toResponse(Workout w, TemplateAssignees assignees) {
        java.util.Map<String, com.adrifit.backend.video.dto.ExerciseVideoDtos.DemoVideoRef> videos = demoVideos(w);
        List<WorkoutExerciseResponse> exercises = w.getExercises() == null
                ? List.of()
                : w.getExercises().stream().map(e -> toExerciseResponse(e, videos)).toList();
        return new WorkoutResponse(
                w.getId(),
                w.getName(),
                w.getDescription(),
                w.getObjective(),
                w.getDaysPerWeek(),
                w.getLevel(),
                w.getDurationWeeks(),
                w.getCreatedAt(),
                w.getUpdatedAt() != null ? w.getUpdatedAt() : w.getCreatedAt(),
                exercises,
                assignees == null ? null : assignees.first(),
                assignees == null ? null : assignees.count()
        );
    }

    /** Demonstration videos of the routine's exercises, in the routine's space (one query). */
    public java.util.Map<String, com.adrifit.backend.video.dto.ExerciseVideoDtos.DemoVideoRef> demoVideos(Workout w) {
        if (w.getExercises() == null || w.getExercises().isEmpty()) {
            return java.util.Map.of();
        }
        return exerciseVideos.refsFor(w.isSandbox(), w.getExercises().stream().map(WorkoutExercise::getExerciseName).toList());
    }

    public ClientWorkoutResponse toClientWorkoutResponse(ClientWorkout cw) {
        return new ClientWorkoutResponse(
                cw.getId(),
                cw.getClientId(),
                toResponse(cw.getWorkout()),
                cw.getAssignedAt(),
                cw.getEndDate(),
                cw.isActive()
        );
    }
}
