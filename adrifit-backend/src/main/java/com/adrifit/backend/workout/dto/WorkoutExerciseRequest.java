package com.adrifit.backend.workout.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.Valid;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * An exercise of a routine. With {@code blocks} the legacy columns (sets, reps, rir, rest, warm-up
 * and approximate reps) are derived from them by the service and the values sent here are ignored;
 * without blocks (older app versions) they are stored as sent.
 */
public record WorkoutExerciseRequest(
        Long id,
        @NotBlank String exerciseName,
        @Min(1) Integer sets,
        Integer reps,
        Integer rir,
        Integer restSeconds,
        @Size(max = 1000, message = "Las notas del ejercicio admiten 1000 caracteres como máximo") String notes,
        @NotNull @Min(0) Integer orderIndex,
        Integer dayNumber,
        String dayName,
        String warmUpSets,
        String approxReps,
        @Size(max = 40, message = "El grupo muscular admite 40 caracteres como máximo") String muscleGroup,
        @Size(max = 8, message = "Máximo 8 bloques por ejercicio")
        List<@NotNull(message = "Bloque vacío") @Valid ExerciseBlock> blocks
) {

    public boolean hasBlocks() {
        return blocks != null && !blocks.isEmpty();
    }

    /** The series come from the blocks or, without blocks, have to be given. */
    @JsonIgnore
    @AssertTrue(message = "Indica las series del ejercicio o añade al menos un bloque")
    public boolean isSetsOrBlocksGiven() {
        return sets != null || hasBlocks();
    }

    /**
     * Warm-ups are not logged: an exercise made only of them would leave the client a working set to
     * log that the routine doesn't prescribe (mobility and the like fit in an "Otro" block).
     */
    @JsonIgnore
    @AssertTrue(message = "Añade al menos un bloque de trabajo: las aproximaciones no cuentan como serie")
    public boolean isWorkBlockGiven() {
        return !hasBlocks() || blocks.stream().anyMatch(b -> b != null && b.type() != BlockType.WARMUP);
    }

    /** A Back Off is the lighter work after a Top Set: there has to be one before it in the exercise. */
    @JsonIgnore
    @AssertTrue(message = "Las series Back Off van después de una Top Set: añade antes la Top Set")
    public boolean isBackOffAfterTopSet() {
        if (!hasBlocks()) {
            return true;
        }
        boolean topSet = false;
        for (ExerciseBlock b : blocks) {
            if (b == null || b.type() == null) {
                continue;
            }
            if (b.type() == BlockType.TOP_SET) {
                topSet = true;
            } else if (b.type() == BlockType.BACK_OFF && !topSet) {
                return false;
            }
        }
        return true;
    }
}
