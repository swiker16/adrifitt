package com.adrifit.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ChainSegment;
import com.adrifit.backend.workout.dto.CustomField;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import com.adrifit.backend.workout.service.BlockText;
import com.adrifit.backend.workout.service.ExerciseBlocks;
import java.util.List;
import org.junit.jupiter.api.Test;

/** The Spanish lines of the PDF (the app's blockSummary writes the same ones). */
class BlockTextTest {

    private static ExerciseBlock.ExerciseBlockBuilder of(BlockType type) {
        return ExerciseBlock.builder().type(type);
    }

    @Test
    void describesEveryType() {
        assertThat(BlockText.describe(of(BlockType.WARMUP).sets(1).reps("12").rir(1).restSeconds(90).build()))
                .isEqualTo("Aproximaciones: 1 × 12 · RIR 1 · 90 s");
        assertThat(BlockText.describe(of(BlockType.REST_PAUSE).sets(2).miniSets(List.of(5, 5, 5)).miniRestSeconds(15)
                .sameWeight(true).rirFinal(0).build()))
                .isEqualTo("Rest-pause: 2 series · 5+5+5 reps · 15 s entre mini-series · mismo peso · RIR final 0");
        assertThat(BlockText.describe(of(BlockType.NORMAL).sets(2).reps("12").rir(1).tempoUp(2).tempoDown(5).restSeconds(120).build()))
                .isEqualTo("Serie lineal: 2 × 12 · RIR 1 · tempo 2″↑ 5″↓ · 120 s");
        assertThat(BlockText.describe(of(BlockType.TOP_SET).sets(1).reps("5").targetWeightKg(new java.math.BigDecimal("120"))
                .rir(1).restSeconds(180).build()))
                .isEqualTo("Top Set: 1 × 5 · 120 kg · RIR 1 · 3 min");
        assertThat(BlockText.describe(of(BlockType.BACK_OFF).sets(3).reps("8").targetWeightKg(new java.math.BigDecimal("102.50"))
                .dropPercent(15).restSeconds(120).build()))
                .isEqualTo("Back Off: 3 × 8 · 102,5 kg · −15 % del Top Set · 120 s");
        assertThat(BlockText.describe(of(BlockType.DROP_SET).sets(2).reps("10").dropPercent(20).drops(2).finalReps("al fallo")
                .restSeconds(90).build()))
                .isEqualTo("Drop set: 2 × 10 · −20 % × 2 · reps finales al fallo · 90 s");
        assertThat(BlockText.describe(of(BlockType.MYO_REPS).sets(1).activationReps("12-15").miniSetCount(4).miniReps("3-5")
                .miniRestSeconds(5).build()))
                .isEqualTo("Myo-reps: activación 12-15 · 4 × 3-5 · 5 s");
        assertThat(BlockText.describe(of(BlockType.CLUSTER).sets(3).miniSetCount(4).miniReps("3").miniRestSeconds(15)
                .restSeconds(120).build()))
                .isEqualTo("Cluster: 3 series · 4 × 3 reps · 15 s / 120 s");
        assertThat(BlockText.describe(of(BlockType.SUPERSET).partnerExercise("Curl martillo").sets(3).reps("10").partnerReps("12")
                .restSeconds(90).build()))
                .isEqualTo("Superset con Curl martillo: 3 × 10 + 12 · 90 s");
        assertThat(BlockText.describe(of(BlockType.ISOMETRIC).holdSeconds(30).sets(3).restSeconds(60).build()))
                .isEqualTo("Isométrica: 3 × 30 s · 60 s");
        assertThat(BlockText.describe(of(BlockType.AMRAP).durationSeconds(300).minReps(30).restSeconds(120).build()))
                .isEqualTo("AMRAP: 5 min · mín. 30 reps · 120 s");
        assertThat(BlockText.describe(of(BlockType.OTHER).fields(List.of(new CustomField("Etiqueta", "valor"))).build()))
                .isEqualTo("Otro: Etiqueta: valor");
    }

    @Test
    void chainedSetsReadStretchByStretch() {
        List<ChainSegment> chain = List.of(
                ChainSegment.builder().reps("10").restSeconds(10).build(),
                ChainSegment.builder().reps("3").restSeconds(15).load("50 kg").rir(1).build(),
                ChainSegment.builder().reps("8").tempoUp(1).tempoDown(3).note("al fallo técnico").build());
        ExerciseBlock b = of(BlockType.CHAINED).segments(chain).sameWeight(false).restSeconds(150).build();
        assertThat(BlockText.describe(b))
                .isEqualTo("Series encadenadas: 10 (10 s) → 3 @ 50 kg RIR 1 (15 s) → 8 tempo 1″↑ 3″↓ · carga variable · 2 min 30 s al terminar");
        assertThat(BlockText.chainHeader(b)).isEqualTo("3 tramos · carga variable · 2 min 30 s al terminar");
        assertThat(BlockText.segment(chain.get(0), 1, false)).isEqualTo("Tramo 1: 10 reps · descanso 10 s");
        assertThat(BlockText.segment(chain.get(1), 2, false)).isEqualTo("Tramo 2: 3 reps · 50 kg · RIR 1 · descanso 15 s");
        assertThat(BlockText.segment(chain.get(2), 3, true)).isEqualTo("Tramo 3: 8 reps · tempo 1″↑ 3″↓ · último tramo · al fallo técnico");
        // Nothing said about the load, no rest at the end: nothing invented.
        assertThat(BlockText.describe(of(BlockType.CHAINED).segments(chain.subList(0, 1)).build())).isEqualTo("Series encadenadas: 10");
        assertThat(of(BlockType.CHAINED).segments(chain).build().loggedSets()).isEqualTo(3);
        assertThat(of(BlockType.NORMAL).sets(4).build().loggedSets()).isEqualTo(4);
    }

    @Test
    void titlesOverrideTheTypeAndTimesReadNaturally() {
        assertThat(BlockText.describe(of(BlockType.NORMAL).title("Serie top").sets(1).reps("6").build())).isEqualTo("Serie top: 1 × 6");
        assertThat(BlockText.describe(of(BlockType.SUPERSET).title("Biserie").partnerExercise("Fondos").sets(3).reps("10").build()))
                .isEqualTo("Biserie: con Fondos · 3 × 10");
        assertThat(BlockText.rest(90)).isEqualTo("90 s");
        assertThat(BlockText.rest(120)).isEqualTo("120 s");
        assertThat(BlockText.rest(180)).isEqualTo("3 min");
        assertThat(BlockText.rest(150)).isEqualTo("2 min 30 s");
        assertThat(BlockText.duration(90)).isEqualTo("1 min 30 s");
        assertThat(BlockText.duration(45)).isEqualTo("45 s");
    }

    @Test
    void legacyWarmUpTextsAreParsedBestEffort() {
        assertThat(ExerciseBlocks.fromLegacy(legacy("2 × 15/12 (RIR 2)")).get(0))
                .isEqualTo(of(BlockType.WARMUP).sets(2).reps("15/12").rir(2).build());
        assertThat(ExerciseBlocks.fromLegacy(legacy("2×5")).get(0)).isEqualTo(of(BlockType.WARMUP).sets(2).reps("5").build());
        assertThat(ExerciseBlocks.fromLegacy(legacy("1 × 12 (15 RM)")).get(0))
                .isEqualTo(of(BlockType.WARMUP).sets(1).reps("12").note("1 × 12 (15 RM)").build());
        assertThat(ExerciseBlocks.fromLegacy(legacy("20 reps (RIR 3)")).get(0))
                .isEqualTo(of(BlockType.WARMUP).sets(1).note("20 reps (RIR 3)").build());
        assertThat(ExerciseBlocks.fromLegacy(legacy("3 aproximaciones progresivas")).get(0))
                .isEqualTo(of(BlockType.WARMUP).sets(3).note("3 aproximaciones progresivas").build());
        assertThat(ExerciseBlocks.fromLegacy(legacy("2 series ligeras")).get(0))
                .isEqualTo(of(BlockType.WARMUP).sets(2).note("2 series ligeras").build());
    }

    private static WorkoutExercise legacy(String warmUp) {
        return WorkoutExercise.builder().exerciseName("X").sets(3).warmUpSets(warmUp).orderIndex(0).build();
    }
}
