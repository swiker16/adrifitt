package com.adrifit.backend.workout.service;

import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ChainSegment;
import com.adrifit.backend.workout.dto.CustomField;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Blocks of a routine exercise ↔ the legacy columns. Routines saved with blocks also fill sets, reps,
 * RIR, rest, warm-up and approximate reps (derived here), so the PDF, the logs, the dashboard and
 * older app versions keep working. Routines saved before blocks existed get their blocks derived
 * from those columns (best effort: nothing typed by the trainer is lost, it ends up in a note).
 */
public final class ExerciseBlocks {

    private static final Pattern FIRST_INT = Pattern.compile("\\d+");
    private static final Pattern REPS = Pattern.compile(ExerciseBlock.REPS);
    private static final String REPS_PART = "(\\d{1,3}(?:\\s*[-/]\\s*\\d{1,3})*)";
    /** "1 × 12 (RIR 3)", "2×5", "1 x 12 RIR 1", "2 × 15/12 (RIR 2)". */
    private static final Pattern WARM_UP = Pattern.compile(
            "^\\s*(\\d{1,2})\\s*[×xX*]\\s*" + REPS_PART + "\\s*(?:\\(?\\s*RIR\\s*(\\d{1,2})\\s*\\)?)?\\s*$");
    /** Same start with more text after it ("1 × 12 (15 RM)", "1 × 10 (RIR 2) · 1 × 12 (RIR 1)"). */
    private static final Pattern WARM_UP_START = Pattern.compile("^\\s*(\\d{1,2})\\s*[×xX*]\\s*" + REPS_PART);
    /** "3 aproximaciones", "2 series ligeras": a count of sets (unlike "20 reps", which is reps). */
    private static final Pattern LEADING_NUMBER = Pattern.compile("\\s*(\\d{1,2})\\s*(?:series?|aprox\\w*|tandas?)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE | Pattern.UNICODE_CHARACTER_CLASS);

    private ExerciseBlocks() {
    }

    // ── Saving ──────────────────────────────────────────────────────────────

    /** Only the fields the block's type uses; texts trimmed, blanks and empty lists as null. */
    public static ExerciseBlock sanitize(ExerciseBlock b) {
        BlockType t = b.type();
        return new ExerciseBlock(
                t,
                text(b.title()),
                text(b.subtitle()),
                t.uses("sets") ? b.sets() : null,
                t.uses("reps") ? reps(b.reps()) : null,
                t.uses("rir") ? b.rir() : null,
                t.uses("restSeconds") ? b.restSeconds() : null,
                t.uses("tempoUp") ? b.tempoUp() : null,
                t.uses("tempoDown") ? b.tempoDown() : null,
                t.uses("targetWeightKg") ? weight(b.targetWeightKg()) : null,
                t.uses("miniSets") && b.miniSets() != null && !b.miniSets().isEmpty() ? List.copyOf(b.miniSets()) : null,
                t.uses("miniRestSeconds") ? b.miniRestSeconds() : null,
                t.uses("sameWeight") ? b.sameWeight() : null,
                t.uses("rirFinal") ? b.rirFinal() : null,
                t.uses("dropPercent") ? b.dropPercent() : null,
                t.uses("drops") ? b.drops() : null,
                t.uses("finalReps") ? text(b.finalReps()) : null,
                t.uses("activationReps") ? reps(b.activationReps()) : null,
                t.uses("miniSetCount") ? b.miniSetCount() : null,
                t.uses("miniReps") ? reps(b.miniReps()) : null,
                t.uses("partnerExercise") ? text(b.partnerExercise()) : null,
                t.uses("partnerReps") ? reps(b.partnerReps()) : null,
                t.uses("holdSeconds") ? b.holdSeconds() : null,
                t.uses("durationSeconds") ? b.durationSeconds() : null,
                t.uses("minReps") ? b.minReps() : null,
                t.uses("segments") ? segments(b.segments(), Boolean.TRUE.equals(b.sameWeight())) : null,
                t.uses("fields") ? fields(b.fields()) : null,
                text(b.note()));
    }

    /**
     * Fills the legacy columns from the (sanitized) blocks. Warm-ups don't count as series:
     * <ul>
     *   <li>sets: sum of the series of the other blocks (a block without series counts as one, a chain
 *       counts its stretches; at least 1);</li>
     *   <li>reps: first number of the first working block's reps (rest-pause: its first mini-set;
     *       myo-reps: the activation; cluster: the reps per mini-set);</li>
     *   <li>rir / rest: those of the first working block (rest-pause: its final RIR);</li>
     *   <li>warm-up: "1×12 · RIR 1" (several joined with " + "); approximate reps: "5+5+5", "8-10"…</li>
     * </ul>
     */
    public static void deriveLegacyColumns(WorkoutExercise e, List<ExerciseBlock> blocks) {
        List<ExerciseBlock> work = blocks.stream().filter(b -> b.type() != BlockType.WARMUP).toList();
        ExerciseBlock first = work.isEmpty() ? null : work.get(0);
        e.setSets(Math.max(1, work.stream().mapToInt(ExerciseBlock::loggedSets).sum()));
        e.setReps(first == null ? null : targetReps(first));
        e.setRir(first == null ? null : first.rir() != null ? first.rir() : first.rirFinal());
        e.setRestSeconds(first == null ? null : first.restSeconds());
        e.setWarmUpSets(cut(warmUpSummary(blocks), 50));
        e.setApproxReps(first == null ? null : cut(repsSummary(first), 50));
    }

    // ── Reading exercises saved without blocks ──────────────────────────────

    /**
     * Blocks of an exercise saved without them: a warm-up parsed from the "aproximaciones" text
     * ("1 × 12 (RIR 3)"; anything else is kept as its note) and a normal series with the sets, reps
     * ("8-10" approximate reps, or the number), RIR and rest. Values are clamped to the block limits so
     * the routine can be saved again from the editor as it comes.
     */
    public static List<ExerciseBlock> fromLegacy(WorkoutExercise e) {
        List<ExerciseBlock> out = new ArrayList<>();
        String warmUp = text(e.getWarmUpSets());
        if (warmUp != null) {
            Matcher full = WARM_UP.matcher(warmUp);
            Matcher start = WARM_UP_START.matcher(warmUp);
            if (full.matches()) {
                out.add(warmUp(clamp(Integer.parseInt(full.group(1)), 1, 20), reps(full.group(2)),
                        full.group(3) != null ? clamp(Integer.parseInt(full.group(3)), 0, 10) : null, null));
            } else if (start.lookingAt()) {
                out.add(warmUp(clamp(Integer.parseInt(start.group(1)), 1, 20), reps(start.group(2)), null, cut(warmUp, 300)));
            } else {
                // Free text such as "3 aproximaciones progresivas": that count is still the sets.
                Matcher lead = LEADING_NUMBER.matcher(warmUp);
                int sets = lead.lookingAt() ? clamp(Integer.parseInt(lead.group(1)), 1, 20) : 1;
                out.add(warmUp(sets, null, null, cut(warmUp, 300)));
            }
        }
        String approx = text(e.getApproxReps());
        String reps = null;
        String note = null;
        if (approx != null && REPS.matcher(approx).matches()) {
            reps = reps(approx);
        } else {
            reps = e.getReps() != null ? String.valueOf(clamp(e.getReps(), 0, 999)) : null;
            note = approx != null ? cut("Reps: " + approx, 300) : null;
        }
        out.add(ExerciseBlock.builder().type(BlockType.NORMAL).sets(clamp(e.getSets() != null ? e.getSets() : 1, 1, 20))
                .reps(reps).rir(clampOrNull(e.getRir(), 0, 10)).restSeconds(clampOrNull(e.getRestSeconds(), 0, 900))
                .note(note).build());
        return out;
    }

    // ── internals ───────────────────────────────────────────────────────────

    private static ExerciseBlock warmUp(Integer sets, String reps, Integer rir, String note) {
        return ExerciseBlock.builder().type(BlockType.WARMUP).sets(sets).reps(reps).rir(rir).note(note).build();
    }

    private static Integer targetReps(ExerciseBlock b) {
        return switch (b.type()) {
            case REST_PAUSE -> b.miniSets() != null && !b.miniSets().isEmpty() ? b.miniSets().get(0) : null;
            case MYO_REPS -> firstInt(b.activationReps());
            case CLUSTER -> firstInt(b.miniReps());
            case CHAINED -> b.segments() != null && !b.segments().isEmpty() ? firstInt(b.segments().get(0).reps()) : null;
            case ISOMETRIC, AMRAP, OTHER -> null;
            default -> firstInt(b.reps());
        };
    }

    private static String repsSummary(ExerciseBlock b) {
        return switch (b.type()) {
            case REST_PAUSE -> b.miniSets() == null ? null
                    : b.miniSets().stream().map(String::valueOf).collect(Collectors.joining("+"));
            case DROP_SET -> b.reps() != null ? b.reps() + " + DS" : "DS";
            case SUPERSET -> b.reps() != null && b.partnerReps() != null ? b.reps() + " + " + b.partnerReps() : b.reps();
            case MYO_REPS -> b.activationReps()
                    + (b.miniSetCount() != null && b.miniReps() != null ? " + " + b.miniSetCount() + "×" + b.miniReps() : "");
            case CLUSTER -> b.miniSetCount() != null && b.miniReps() != null ? b.miniSetCount() + "×" + b.miniReps() : b.miniReps();
            case ISOMETRIC -> b.holdSeconds() != null ? b.holdSeconds() + " s" : null;
            case CHAINED -> b.segments() == null ? null
                    : b.segments().stream().map(ChainSegment::reps).collect(Collectors.joining("+"));
            case AMRAP -> b.durationSeconds() != null ? "AMRAP " + BlockText.duration(b.durationSeconds()) : "AMRAP";
            case OTHER -> null;
            default -> b.reps();
        };
    }

    private static String warmUpSummary(List<ExerciseBlock> blocks) {
        String joined = blocks.stream().filter(b -> b.type() == BlockType.WARMUP).map(b -> {
            String sr = b.sets() != null && b.reps() != null ? b.sets() + "×" + b.reps()
                    : b.reps() != null ? b.reps() + " reps"
                    : b.sets() != null && b.note() == null ? b.sets() + (b.sets() == 1 ? " serie" : " series")
                    : b.note() != null ? b.note() : b.title() != null ? b.title() : BlockType.WARMUP.label();
            return b.rir() != null ? sr + " · RIR " + b.rir() : sr;
        }).collect(Collectors.joining(" + "));
        return joined.isEmpty() ? null : joined;
    }

    /**
     * Stretches with their texts trimmed (reps without spaces). The last one has no rest after it, and
     * with the same load throughout only the first stretch keeps one.
     */
    private static List<ChainSegment> segments(List<ChainSegment> segments, boolean sameWeight) {
        if (segments == null) {
            return null;
        }
        List<ChainSegment> in = segments.stream().filter(Objects::nonNull).toList();
        List<ChainSegment> out = new ArrayList<>(in.size());
        for (int i = 0; i < in.size(); i++) {
            ChainSegment s = in.get(i);
            out.add(new ChainSegment(reps(s.reps()), i < in.size() - 1 ? s.restSeconds() : null,
                    sameWeight && i > 0 ? null : text(s.load()), s.rir(), s.tempoUp(), s.tempoDown(), text(s.note())));
        }
        return out.isEmpty() ? null : List.copyOf(out);
    }

    private static List<CustomField> fields(List<CustomField> fields) {
        if (fields == null) {
            return null;
        }
        List<CustomField> out = fields.stream()
                .filter(f -> f != null && text(f.label()) != null)
                .map(f -> new CustomField(text(f.label()), text(f.value())))
                .toList();
        return out.isEmpty() ? null : out;
    }

    private static Integer firstInt(String s) {
        if (s == null) {
            return null;
        }
        Matcher m = FIRST_INT.matcher(s);
        return m.find() ? Integer.parseInt(m.group()) : null;
    }

    /** Reps without spaces ("8 - 10" → "8-10"); blank → null. */
    private static String reps(String s) {
        String t = text(s);
        return t == null ? null : t.replaceAll("\\s+", "");
    }

    static String text(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max - 1).trim() + "…";
    }

    private static int clamp(int v, int min, int max) {
        return Math.max(min, Math.min(max, v));
    }

    private static Integer clampOrNull(Integer v, int min, int max) {
        return v == null ? null : clamp(v, min, max);
    }

    /** Target weight as stored: 2 decimals, trailing zeros out ("100", "82.5"). */
    public static java.math.BigDecimal weight(java.math.BigDecimal kg) {
        if (kg == null) {
            return null;
        }
        java.math.BigDecimal v = kg.setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros();
        return v.scale() < 0 ? v.setScale(0) : v; // 120, never 1.2E+2
    }
}
