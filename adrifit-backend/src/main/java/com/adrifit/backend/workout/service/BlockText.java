package com.adrifit.backend.workout.service;

import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * One-line Spanish description of a block, as printed in the routine PDF ("Calentamiento: 1 × 12 ·
 * RIR 1 · 90 s", "Rest-pause: 2 series · 5+5+5 reps · 15 s entre mini-series · mismo peso · RIR final
 * 0"…). The app writes the same text (shared/utils/blocks.ts, blockSummary): keep both in step.
 */
public final class BlockText {

    private static final String SEP = " · ";

    private BlockText() {
    }

    /** "Label: details" (just the label when the block has no details). */
    public static String describe(ExerciseBlock b) {
        String details = details(b);
        return details.isEmpty() ? label(b) : label(b) + ": " + details;
    }

    /** The block's title, else its type ("Superset con Curl martillo" for a superset without title). */
    public static String label(ExerciseBlock b) {
        String title = ExerciseBlocks.text(b.title());
        if (title != null) {
            return title;
        }
        if (b.type() == BlockType.SUPERSET && ExerciseBlocks.text(b.partnerExercise()) != null) {
            return "Superset con " + b.partnerExercise().trim();
        }
        return b.type().label();
    }

    /** Everything but the label, e.g. "2 × 12 · RIR 1 · tempo 2″↑ 5″↓ · 120 s". */
    public static String details(ExerciseBlock b) {
        List<String> p = new ArrayList<>();
        switch (b.type()) {
            case WARMUP -> {
                add(p, setsReps(b.sets(), b.reps()));
                add(p, b.rir() != null ? "RIR " + b.rir() : null);
                add(p, rest(b.restSeconds()));
            }
            case NORMAL -> {
                add(p, setsReps(b.sets(), b.reps()));
                add(p, b.rir() != null ? "RIR " + b.rir() : null);
                add(p, tempo(b.tempoUp(), b.tempoDown()));
                add(p, rest(b.restSeconds()));
            }
            case REST_PAUSE -> {
                add(p, series(b.sets()));
                add(p, b.miniSets() != null && !b.miniSets().isEmpty()
                        ? b.miniSets().stream().map(String::valueOf).collect(Collectors.joining("+")) + " reps" : null);
                add(p, b.miniRestSeconds() != null ? b.miniRestSeconds() + " s entre mini-series" : null);
                add(p, Boolean.TRUE.equals(b.sameWeight()) ? "mismo peso" : null);
                add(p, b.rirFinal() != null ? "RIR final " + b.rirFinal() : null);
                add(p, rest(b.restSeconds()));
            }
            case DROP_SET -> {
                add(p, setsReps(b.sets(), b.reps()));
                add(p, b.dropPercent() != null ? "−" + b.dropPercent() + " %" + (b.drops() != null ? " × " + b.drops() : "") : null);
                add(p, ExerciseBlocks.text(b.finalReps()) != null ? "reps finales " + b.finalReps().trim() : null);
                add(p, rest(b.restSeconds()));
            }
            case MYO_REPS -> {
                add(p, b.sets() != null && b.sets() > 1 ? series(b.sets()) : null);
                add(p, b.activationReps() != null ? "activación " + b.activationReps() : null);
                add(p, b.miniSetCount() != null && b.miniReps() != null ? b.miniSetCount() + " × " + b.miniReps()
                        : b.miniSetCount() != null ? b.miniSetCount() + " mini-series"
                        : b.miniReps() != null ? b.miniReps() + " reps por mini-serie" : null);
                add(p, b.miniRestSeconds() != null ? b.miniRestSeconds() + " s" : null);
            }
            case CLUSTER -> {
                add(p, series(b.sets()));
                add(p, b.miniSetCount() != null && b.miniReps() != null ? b.miniSetCount() + " × " + b.miniReps() + " reps"
                        : b.miniReps() != null ? b.miniReps() + " reps por mini-serie" : null);
                add(p, b.miniRestSeconds() != null && b.restSeconds() != null
                        ? b.miniRestSeconds() + " s / " + rest(b.restSeconds())
                        : b.miniRestSeconds() != null ? b.miniRestSeconds() + " s entre mini-series" : rest(b.restSeconds()));
            }
            case SUPERSET -> {
                if (ExerciseBlocks.text(b.title()) != null && ExerciseBlocks.text(b.partnerExercise()) != null) {
                    add(p, "con " + b.partnerExercise().trim());
                }
                String reps = b.reps() != null && b.partnerReps() != null ? b.reps() + " + " + b.partnerReps()
                        : b.reps() != null ? b.reps() : b.partnerReps();
                add(p, setsReps(b.sets(), reps));
                add(p, rest(b.restSeconds()));
            }
            case ISOMETRIC -> {
                add(p, b.holdSeconds() != null
                        ? (b.sets() != null ? b.sets() + " × " : "") + b.holdSeconds() + " s" : series(b.sets()));
                add(p, rest(b.restSeconds()));
            }
            case AMRAP -> {
                add(p, b.durationSeconds() != null ? duration(b.durationSeconds()) : null);
                add(p, b.minReps() != null ? "mín. " + b.minReps() + " reps" : null);
                add(p, rest(b.restSeconds()));
            }
            case OTHER -> {
                add(p, series(b.sets()));
                if (b.fields() != null) {
                    b.fields().forEach(f -> add(p, ExerciseBlocks.text(f.value()) != null ? f.label() + ": " + f.value().trim() : f.label()));
                }
            }
        }
        return String.join(SEP, p);
    }

    /** Rest between series: "90 s" up to two minutes, then "3 min", "2 min 30 s". */
    public static String rest(Integer seconds) {
        if (seconds == null) {
            return null;
        }
        return seconds <= 120 ? seconds + " s" : minutes(seconds);
    }

    /** A length of time: "45 s", "5 min", "1 min 30 s". */
    public static String duration(Integer seconds) {
        if (seconds == null) {
            return null;
        }
        return seconds < 60 ? seconds + " s" : minutes(seconds);
    }

    private static String minutes(int seconds) {
        int m = seconds / 60;
        int s = seconds % 60;
        return s == 0 ? m + " min" : m + " min " + s + " s";
    }

    private static String setsReps(Integer sets, String reps) {
        if (sets != null && reps != null) {
            return sets + " × " + reps;
        }
        return reps != null ? reps + " reps" : series(sets);
    }

    private static String series(Integer sets) {
        return sets == null ? null : sets + (sets == 1 ? " serie" : " series");
    }

    private static String tempo(Integer up, Integer down) {
        if (up == null && down == null) {
            return null;
        }
        return ("tempo " + (up != null ? up + "″↑" : "") + " " + (down != null ? down + "″↓" : "")).trim();
    }

    private static void add(List<String> parts, String part) {
        if (part != null && !part.isBlank()) {
            parts.add(part);
        }
    }
}
