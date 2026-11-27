import { ExerciseBlock } from '../../../shared/models/workout.model';
import { blockCodeChip } from '../../../shared/utils/blocks';

describe('Mi rutina · chips of a done exercise', () => {
  it('writes each block short, with the code of its type', () => {
    const chips: [ExerciseBlock, string][] = [
      [{ type: 'WARMUP', sets: 1, reps: '12', rir: 3 }, 'A 1 × 12'],
      [{ type: 'TOP_SET', sets: 1, reps: '5', targetWeightKg: 120 }, 'TS 1 × 5 @ 120 kg'],
      [{ type: 'BACK_OFF', sets: 3, reps: '8' }, 'BO 3 × 8'],
      [{ type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15 }, 'RP 2 · 5+5+5'],
      [{ type: 'NORMAL', sets: 2, reps: '8-10', rir: 2 }, 'S 2 × 8-10'],
      [{ type: 'DROP_SET', sets: 2, reps: '10', dropPercent: 20, drops: 2 }, 'DS 2 × 10'],
      [{ type: 'MYO_REPS', sets: 1, activationReps: '12-15', miniSetCount: 4, miniReps: '3-5' }, 'MR 12-15 + 4×3-5'],
      [{ type: 'CLUSTER', sets: 3, miniSetCount: 4, miniReps: '3' }, 'CL 3 · 4×3'],
      [{ type: 'SUPERSET', partnerExercise: 'Face pull', sets: 3, reps: '10', partnerReps: '12' }, 'SS 3 × 10+12'],
      [{ type: 'ISOMETRIC', holdSeconds: 30, sets: 3 }, 'ISO 3 × 30 s'],
      [{ type: 'AMRAP', durationSeconds: 300, minReps: 30 }, 'AMRAP 5 min'],
      [{ type: 'CHAINED', segments: [{ reps: '10', restSeconds: 10 }, { reps: '3', restSeconds: 15 }, { reps: '8' }] }, 'SE 10+3+8'],
      [{ type: 'OTHER', title: 'FST-7', sets: 7 }, 'FST-7 7'],
      [{ type: 'OTHER', fields: [{ label: 'Tiempo', value: '10 min' }] }, 'Otro'],
    ];
    for (const [block, text] of chips) expect(blockCodeChip(block)).withContext(block.type).toBe(text);
  });

  it('keeps the code alone when the block has no numbers', () => {
    expect(blockCodeChip({ type: 'NORMAL' })).toBe('S');
    expect(blockCodeChip({ type: 'NORMAL', reps: '12' })).toBe('S 12');
    expect(blockCodeChip({ type: 'REST_PAUSE', miniSets: [6, 4] })).toBe('RP 6+4');
  });
});
