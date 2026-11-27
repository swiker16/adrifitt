package com.adrifit.backend.workout.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import lombok.Builder;

/**
 * One block of a routine exercise ("Aproximaciones 1 × 12 RIR 3", "Rest-pause 5 + 5 + 5"…). Flat on
 * purpose: every field is optional except the type, and each type uses only some of them (see
 * {@link BlockType}); the ones a type needs are checked by {@link ValidExerciseBlock}. The field
 * names are the API contract with the app and the shape stored in workout_exercises.blocks_json.
 */
@ValidExerciseBlock
@JsonInclude(JsonInclude.Include.NON_NULL)
@Builder
public record ExerciseBlock(
        @NotNull(message = "Elige el tipo de serie de cada bloque") BlockType type,
        @Size(max = 60, message = "El título de un bloque admite 60 caracteres como máximo") String title,
        @Size(max = 120, message = "El subtítulo de un bloque admite 120 caracteres como máximo") String subtitle,

        @Min(value = 1, message = "Las series de un bloque van de 1 a 20")
        @Max(value = 20, message = "Las series de un bloque van de 1 a 20") Integer sets,
        @Size(max = 30, message = "Repeticiones: 30 caracteres como máximo")
        @Pattern(regexp = REPS, message = "Repeticiones: usa números separados por - o / (p. ej. 12, 8-10 o 12/10/8)") String reps,
        @Min(value = 0, message = "El RIR va de 0 a 10") @Max(value = 10, message = "El RIR va de 0 a 10") Integer rir,
        @Min(value = 0, message = "El descanso va de 0 a 900 segundos")
        @Max(value = 900, message = "El descanso va de 0 a 900 segundos") Integer restSeconds,
        /* Seconds of the concentric (↑) and eccentric (↓) phases. */
        @Min(value = 0, message = "El tempo concéntrico va de 0 a 20 segundos")
        @Max(value = 20, message = "El tempo concéntrico va de 0 a 20 segundos") Integer tempoUp,
        @Min(value = 0, message = "El tempo excéntrico va de 0 a 20 segundos")
        @Max(value = 20, message = "El tempo excéntrico va de 0 a 20 segundos") Integer tempoDown,
        /* Top Set and Back Off: target weight in kg (optional: the trainer may leave it to the client). */
        @jakarta.validation.constraints.DecimalMin(value = "0", message = "El peso objetivo va de 0 a 1000 kg")
        @jakarta.validation.constraints.DecimalMax(value = "1000", message = "El peso objetivo va de 0 a 1000 kg")
        @jakarta.validation.constraints.Digits(integer = 4, fraction = 2, message = "El peso objetivo admite 2 decimales como máximo")
        java.math.BigDecimal targetWeightKg,

        /* Rest-pause: reps of each mini-set (5 + 5 + 5). */
        @Size(max = 10, message = "Rest-pause: 10 mini-series como máximo")
        List<@NotNull(message = "Indica las repeticiones de cada mini-serie")
             @Min(value = 1, message = "Cada mini-serie va de 1 a 100 repeticiones")
             @Max(value = 100, message = "Cada mini-serie va de 1 a 100 repeticiones") Integer> miniSets,
        /* Rest between mini-sets (rest-pause, myo-reps) or the short rest of a cluster. */
        @Min(value = 0, message = "El descanso entre mini-series va de 0 a 120 segundos")
        @Max(value = 120, message = "El descanso entre mini-series va de 0 a 120 segundos") Integer miniRestSeconds,
        Boolean sameWeight,
        @Min(value = 0, message = "El RIR final va de 0 a 10") @Max(value = 10, message = "El RIR final va de 0 a 10") Integer rirFinal,

        /* Drop set. */
        @Min(value = 1, message = "El % de reducción va de 1 a 80")
        @Max(value = 80, message = "El % de reducción va de 1 a 80") Integer dropPercent,
        @Min(value = 1, message = "Las bajadas van de 1 a 5") @Max(value = 5, message = "Las bajadas van de 1 a 5") Integer drops,
        /* Free text: "6-8", "al fallo"… */
        @Size(max = 30, message = "Reps finales: 30 caracteres como máximo") String finalReps,

        /* Myo-reps and cluster. */
        @Size(max = 30, message = "Reps de activación: 30 caracteres como máximo")
        @Pattern(regexp = REPS, message = "Reps de activación: usa números separados por - o / (p. ej. 12-15)") String activationReps,
        @Min(value = 1, message = "Las mini-series van de 1 a 10")
        @Max(value = 10, message = "Las mini-series van de 1 a 10") Integer miniSetCount,
        @Size(max = 30, message = "Reps por mini-serie: 30 caracteres como máximo")
        @Pattern(regexp = REPS, message = "Reps por mini-serie: usa números separados por - o / (p. ej. 3-5)") String miniReps,

        /* Superset: exercise B and its reps (reps = exercise A). */
        @Size(max = 200, message = "El ejercicio B admite 200 caracteres como máximo") String partnerExercise,
        @Size(max = 30, message = "Reps B: 30 caracteres como máximo")
        @Pattern(regexp = REPS, message = "Reps B: usa números separados por - o / (p. ej. 12)") String partnerReps,

        @Min(value = 1, message = "La isometría va de 1 a 600 segundos")
        @Max(value = 600, message = "La isometría va de 1 a 600 segundos") Integer holdSeconds,
        @Min(value = 10, message = "El tiempo del AMRAP va de 10 segundos a 60 minutos")
        @Max(value = 3600, message = "El tiempo del AMRAP va de 10 segundos a 60 minutos") Integer durationSeconds,
        // Same ceiling as a logged set's reps, so a valid AMRAP can always be logged.
        @Min(value = 1, message = "Las reps mínimas van de 1 a 200")
        @Max(value = 200, message = "Las reps mínimas van de 1 a 200") Integer minReps,

        /* Series encadenadas: the stretches, in order. */
        @Size(max = 20, message = "Series encadenadas: 20 tramos como máximo")
        List<@NotNull(message = "Tramo vacío") @Valid ChainSegment> segments,

        @Size(max = 6, message = "Máximo 6 campos personalizados por bloque")
        List<@NotNull @Valid CustomField> fields,
        @Size(max = 300, message = "La nota de un bloque admite 300 caracteres como máximo") String note
) {

    /** Reps as written by the trainer: "12", "8-10", "12/10/8" (blank allowed, stored as empty). */
    public static final String REPS = "^\\s*(\\d{1,3}(\\s*[-/]\\s*\\d{1,3})*)?\\s*$";

    /** Series of the block for the routine totals: a missing count is one series. */
    public int setsOrOne() {
        return sets != null ? sets : 1;
    }

    /**
     * Rows the client logs for the block: one per stretch of a "Series encadenadas" (each with its own
     * weight, reps and rest timer), else its series ({@link #setsOrOne()}).
     */
    public int loggedSets() {
        if (type == BlockType.CHAINED) {
            return segments != null && !segments.isEmpty() ? segments.size() : 1;
        }
        return setsOrOne();
    }
}
