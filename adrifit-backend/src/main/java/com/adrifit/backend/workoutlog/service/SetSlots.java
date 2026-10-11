package com.adrifit.backend.workoutlog.service;

import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * Block of each logged row of an exercise: the working blocks expanded in order (RP 1, RP 2, S 1, S 2…;
 * a "Series encadenadas" gives one row per stretch: SE 1, SE 2…).
 * Warm-ups are not logged. Same rule as the app (shared/utils/blocks.ts, setSlots): keep both in step.
 */
final class SetSlots {

    /** Type of the row's block and its number among the rows of that type ("Rest-pause 2"). */
    record Slot(BlockType type, int index) {
    }

    private SetSlots() {
    }

    /** One slot per row, {@code total} of them; rows past the blocks have none (null). */
    static List<Slot> of(List<ExerciseBlock> blocks, int total) {
        List<Slot> slots = new ArrayList<>(total);
        Map<BlockType, Integer> perType = new EnumMap<>(BlockType.class);
        for (ExerciseBlock b : blocks == null ? List.<ExerciseBlock>of() : blocks) {
            if (b == null || b.type() == null || b.type() == BlockType.WARMUP) {
                continue;
            }
            for (int i = 0; i < b.loggedSets() && slots.size() < total; i++) {
                slots.add(new Slot(b.type(), perType.merge(b.type(), 1, Integer::sum)));
            }
        }
        while (slots.size() < total) {
            slots.add(null);
        }
        return slots;
    }
}
