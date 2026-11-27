package com.adrifit.backend.workout.dto;

import java.util.Set;

/**
 * Series type of a block of a routine exercise. Each type uses a subset of the (flat) fields of
 * {@link ExerciseBlock}; title, subtitle and note are common to all of them. The service drops the
 * fields a type does not use before storing a block.
 */
public enum BlockType {
    /** Approach sets before the work (not logged). Shown as "Aproximaciones" (it was "Calentamiento"). */
    WARMUP("Aproximaciones", "sets", "reps", "rir", "restSeconds"),
    /** Straight sets. Shown as "Serie lineal" (it was "Serie normal"). */
    NORMAL("Serie lineal", "sets", "reps", "rir", "restSeconds", "tempoUp", "tempoDown"),
    /** The heaviest working set of the exercise: reps and target weight. */
    TOP_SET("Top Set", "sets", "reps", "targetWeightKg", "rir", "restSeconds"),
    /**
     * Lighter sets after a Top Set (it must come after one in the exercise): reps and a target weight, or
     * the % it drops from the Top Set (dropPercent).
     */
    BACK_OFF("Back Off", "sets", "reps", "targetWeightKg", "dropPercent", "rir", "restSeconds"),
    REST_PAUSE("Rest-pause", "sets", "miniSets", "miniRestSeconds", "sameWeight", "rirFinal", "restSeconds"),
    DROP_SET("Drop set", "sets", "reps", "dropPercent", "drops", "finalReps", "restSeconds"),
    MYO_REPS("Myo-reps", "sets", "activationReps", "miniSetCount", "miniReps", "miniRestSeconds"),
    CLUSTER("Cluster", "sets", "miniSetCount", "miniReps", "miniRestSeconds", "restSeconds"),
    SUPERSET("Superset", "partnerExercise", "sets", "reps", "partnerReps", "restSeconds"),
    ISOMETRIC("Isométrica", "holdSeconds", "sets", "restSeconds"),
    AMRAP("AMRAP", "durationSeconds", "minReps", "restSeconds"),
    /**
     * Stretches done one after another with their own short rest ("10 reps, 10 s, 3 reps, 15 s…"):
     * each stretch is a {@link ChainSegment}; sameWeight says whether the load stays (null: not said);
     * restSeconds is the rest after the whole chain.
     */
    CHAINED("Series encadenadas", "segments", "sameWeight", "restSeconds"),
    /** Free method: label/value pairs (and optionally the number of series it counts for). */
    OTHER("Otro", "sets", "fields");

    private final String label;
    private final Set<String> fields;

    BlockType(String label, String... fields) {
        this.label = label;
        this.fields = Set.of(fields);
    }

    /** Spanish name ("Rest-pause", "Serie lineal"…). */
    public String label() {
        return label;
    }

    /** Whether blocks of this type use the given field of {@link ExerciseBlock}. */
    public boolean uses(String field) {
        return fields.contains(field);
    }
}
