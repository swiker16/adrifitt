package com.adrifit.backend.workout.service;

import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ChainSegment;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

/**
 * One-line Spanish description of a block, as printed in the routine PDF ("Aproximaciones: 1 × 12 ·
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
            case TOP_SET -> {
                add(p, setsReps(b.sets(), b.reps()));
                add(p, kg(b.targetWeightKg()));
                add(p, b.rir() != null ? "RIR " + b.rir() : null);
                add(p, rest(b.restSeconds()));
            }
            case BACK_OFF -> {
                add(p, setsReps(b.sets(), b.reps()));
                add(p, kg(b.targetWeightKg()));
                add(p, b.dropPercent() != null ? "−" + b.dropPercent() + " % del Top Set" : null);
                add(p, b.rir() != null ? "RIR " + b.rir() : null);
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
            case CHAINED -> {
                add(p, chain(b.segments()));
                add(p, load(b.sameWeight()));
                add(p, b.restSeconds() != null ? rest(b.restSeconds()) + " al terminar" : null);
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

    /**
     * The stretches of a chain in one line: reps, then any load / RIR / tempo, then the rest after it in
     * brackets: "10 (10 s) → 3 @ 50 kg (15 s) → 8 RIR 1".
     */
    static String chain(List<ChainSegment> segments) {
        if (segments == null || segments.isEmpty()) {
            return null;
        }
        List<String> out = new ArrayList<>();
        for (int i = 0; i < segments.size(); i++) {
            ChainSegment s = segments.get(i);
            StringBuilder t = new StringBuilder(s.reps() != null ? s.reps() : "?");
            if (ExerciseBlocks.text(s.load()) != null) {
                t.append(" @ ").append(s.load().trim());
            }
            if (s.rir() != null) {
                t.append(" RIR ").append(s.rir());
            }
            String tempo = tempo(s.tempoUp(), s.tempoDown());
            if (tempo != null) {
                t.append(' ').append(tempo);
            }
            if (i < segments.size() - 1 && s.restSeconds() != null) {
                t.append(" (").append(rest(s.restSeconds())).append(')');
            }
            out.add(t.toString());
        }
        return String.join(" → ", out);
    }

    /**
     * One stretch on its own line (routine PDF): "Tramo 2: 3 reps · 50 kg · RIR 1 · descanso 15 s", the
     * last one "… · último tramo". Only what the trainer filled in.
     */
    public static String segment(ChainSegment s, int number, boolean last) {
        List<String> p = new ArrayList<>();
        add(p, s.reps() != null ? s.reps() + " reps" : null);
        add(p, ExerciseBlocks.text(s.load()));
        add(p, s.rir() != null ? "RIR " + s.rir() : null);
        add(p, tempo(s.tempoUp(), s.tempoDown()));
        add(p, last ? "último tramo" : s.restSeconds() != null ? "descanso " + rest(s.restSeconds()) : null);
        add(p, ExerciseBlocks.text(s.note()));
        return "Tramo " + number + ": " + String.join(SEP, p);
    }

    /** A chain without its stretches (they go on lines of their own): "6 tramos · misma carga · 2 min al terminar". */
    public static String chainHeader(ExerciseBlock b) {
        List<String> p = new ArrayList<>();
        int n = b.segments() != null ? b.segments().size() : 0;
        add(p, n > 0 ? n + (n == 1 ? " tramo" : " tramos") : null);
        add(p, load(b.sameWeight()));
        add(p, b.restSeconds() != null ? rest(b.restSeconds()) + " al terminar" : null);
        return String.join(SEP, p);
    }

    /** "100 kg", "82,5 kg" (Spanish decimal comma). */
    public static String kg(java.math.BigDecimal kg) {
        return kg == null ? null : ExerciseBlocks.weight(kg).toPlainString().replace('.', ',') + " kg";
    }

    private static String load(Boolean sameWeight) {
        return sameWeight == null ? null : sameWeight ? "misma carga" : "carga variable";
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
