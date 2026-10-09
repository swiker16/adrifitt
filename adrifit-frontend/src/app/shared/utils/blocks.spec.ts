import { ExerciseBlock } from '../models/workout.model';
import {
  BLOCK_TYPE_LIST,
  blockChip,
  blockSeconds,
  blockSummary,
  blockView,
  cleanBlock,
  defaultBlock,
  estimatedMinutes,
  restText,
  setSlots,
  weeklySetsByMuscle,
  workSets,
} from './blocks';

/** Same lines as the routine PDF (backend BlockTextTest): keep both in step. */
describe('blocks', () => {
  it('describes every type like the PDF', () => {
    const lines: [ExerciseBlock, string][] = [
      [{ type: 'WARMUP', sets: 1, reps: '12', rir: 1, restSeconds: 90 }, 'Calentamiento: 1 × 12 · RIR 1 · 90 s'],
      [
        { type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15, sameWeight: true, rirFinal: 0 },
        'Rest-pause: 2 series · 5+5+5 reps · 15 s entre mini-series · mismo peso · RIR final 0',
      ],
      [
        { type: 'NORMAL', sets: 2, reps: '12', rir: 1, tempoUp: 2, tempoDown: 5, restSeconds: 120 },
        'Serie normal: 2 × 12 · RIR 1 · tempo 2″↑ 5″↓ · 120 s',
      ],
      [
        { type: 'DROP_SET', sets: 2, reps: '10', dropPercent: 20, drops: 2, finalReps: 'al fallo', restSeconds: 90 },
        'Drop set: 2 × 10 · −20 % × 2 · reps finales al fallo · 90 s',
      ],
      [
        { type: 'MYO_REPS', sets: 1, activationReps: '12-15', miniSetCount: 4, miniReps: '3-5', miniRestSeconds: 5 },
        'Myo-reps: activación 12-15 · 4 × 3-5 · 5 s',
      ],
      [
        { type: 'CLUSTER', sets: 3, miniSetCount: 4, miniReps: '3', miniRestSeconds: 15, restSeconds: 120 },
        'Cluster: 3 series · 4 × 3 reps · 15 s / 120 s',
      ],
      [
        { type: 'SUPERSET', partnerExercise: 'Curl martillo', sets: 3, reps: '10', partnerReps: '12', restSeconds: 90 },
        'Superset con Curl martillo: 3 × 10 + 12 · 90 s',
      ],
      [{ type: 'ISOMETRIC', holdSeconds: 30, sets: 3, restSeconds: 60 }, 'Isométrica: 3 × 30 s · 60 s'],
      [{ type: 'AMRAP', durationSeconds: 300, minReps: 30, restSeconds: 120 }, 'AMRAP: 5 min · mín. 30 reps · 120 s'],
      [{ type: 'OTHER', fields: [{ label: 'Etiqueta', value: 'valor' }] }, 'Otro: Etiqueta: valor'],
      [{ type: 'NORMAL', title: 'Serie top', sets: 1, reps: '6' }, 'Serie top: 1 × 6'],
    ];
    for (const [block, line] of lines) expect(blockSummary(block)).toBe(line);
  });

  it('writes rests and times naturally', () => {
    expect(restText(90)).toBe('90 s');
    expect(restText(120)).toBe('120 s');
    expect(restText(150)).toBe('2 min 30 s');
    expect(restText(180)).toBe('3 min');
    expect(restText(null)).toBe('');
  });

  it('counts the logged series without the warm-ups', () => {
    expect(workSets([{ type: 'WARMUP', sets: 2 }, { type: 'REST_PAUSE', sets: 2 }, { type: 'NORMAL', sets: 3 }])).toBe(5);
    expect(workSets([{ type: 'AMRAP', durationSeconds: 300 }, { type: 'MYO_REPS', activationReps: '12' }])).toBe(2);
    expect(workSets([{ type: 'WARMUP', sets: 1 }])).toBe(1);
    expect(workSets([])).toBe(1);
  });

  it('labels the log rows with the working blocks in order', () => {
    const blocks: ExerciseBlock[] = [
      { type: 'WARMUP', sets: 1, reps: '12' },
      { type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5] },
      { type: 'NORMAL', sets: 2, reps: '12/10' },
    ];
    const slots = setSlots(blocks, 5);
    expect(slots.map((s) => `${s.code ?? 'Serie'} ${s.index}`)).toEqual(['RP 1', 'RP 2', 'S 1', 'S 2', 'Serie 5']);
    expect(slots.map((s) => s.reps)).toEqual(['15', '15', '12', '10', null]);
    expect(setSlots(blocks, 3).length).toBe(3);
  });

  it('keeps only the fields of the type, without empty values', () => {
    const clean = cleanBlock({
      type: 'WARMUP', title: '  ', sets: 1, reps: ' 12 ', rir: null, restSeconds: 90, tempoUp: 3, dropPercent: 20, note: '',
    });
    expect(clean).toEqual({ type: 'WARMUP', sets: 1, reps: '12', restSeconds: 90 });
    expect(cleanBlock({ type: 'OTHER', fields: [{ label: ' ', value: 'x' }, { label: 'Cadencia', value: ' ' }] }))
      .toEqual({ type: 'OTHER', fields: [{ label: 'Cadencia', value: null }] });
  });

  it('has sensible defaults and a picker entry for every type', () => {
    expect(BLOCK_TYPE_LIST.length).toBe(10);
    for (const meta of BLOCK_TYPE_LIST) {
      const block = defaultBlock(meta.type);
      expect(block.type).toBe(meta.type);
      expect(meta.fieldsText).toBeTruthy();
      expect(meta.cls).toContain('blk');
    }
    expect(defaultBlock('WARMUP')).toEqual({ type: 'WARMUP', sets: 1, reps: '12', rir: 3, restSeconds: 90 });
  });

  it('builds the client card lines', () => {
    const warm = blockView({ type: 'WARMUP', sets: 1, reps: '12', rir: 1, restSeconds: 90 });
    expect(warm.main).toEqual(['1 × 12', 'RIR 1', 'Descanso 90 s']);
    expect(warm.badge).toBe('1 serie');
    const rp = blockView({ type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15, sameWeight: true, rirFinal: 0, restSeconds: 120 });
    expect(rp.main).toEqual(['5 + 5 + 5 reps']);
    expect(rp.subs).toEqual(['15 s entre mini-series · Mismo peso', 'RIR final 0']);
    expect(rp.subtitle).toBe('Alta intensidad · Mismo peso');
    const normal = blockView({ type: 'NORMAL', sets: 2, reps: '12', rir: 1, tempoUp: 2, tempoDown: 5, restSeconds: 120 });
    expect(normal.main).toEqual(['12 reps', 'RIR 1']);
    expect(normal.tempo).toBe('2″ ↑ · 5″ ↓');
    expect(normal.rest).toBe('120 s');
  });

  it('estimates the time of a day: series × (45 s + rest)', () => {
    expect(blockSeconds({ type: 'WARMUP', sets: 1, reps: '12', restSeconds: 90 })).toBe(135);
    expect(blockSeconds({ type: 'NORMAL', sets: 3, reps: '10' })).toBe(135);
    expect(blockSeconds({ type: 'ISOMETRIC', sets: 3, holdSeconds: 45, restSeconds: 60 })).toBe(315);
    expect(blockSeconds({ type: 'AMRAP', durationSeconds: 300, restSeconds: 120 })).toBe(420);
    expect(blockSeconds({ type: 'OTHER' })).toBe(45);
    expect(estimatedMinutes([
      { blocks: [{ type: 'WARMUP', sets: 1, reps: '12', restSeconds: 90 }, { type: 'NORMAL', sets: 2, reps: '10', restSeconds: 120 }] },
      { blocks: null },
      { blocks: [{ type: 'ISOMETRIC', sets: 3, holdSeconds: 45, restSeconds: 60 }] },
    ])).toBe(13);
    expect(estimatedMinutes([])).toBe(0);
  });

  it('writes the short chips of a folded exercise', () => {
    const chips: [ExerciseBlock, string][] = [
      [{ type: 'WARMUP', sets: 1, reps: '12', rir: 3 }, '1 × 12'],
      [{ type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15 }, '2 · 5+5+5'],
      [{ type: 'NORMAL', sets: 2, reps: '8-10' }, '2 × 8-10'],
      [{ type: 'MYO_REPS', activationReps: '12-15', miniSetCount: 4, miniReps: '3-5' }, '12-15 + 4 × 3-5'],
      [{ type: 'DROP_SET', sets: 2, reps: '10', dropPercent: 20 }, '2 × 10 · −20 %'],
      [{ type: 'CLUSTER', sets: 3, miniSetCount: 4, miniReps: '3' }, '3 · 4 × 3'],
      [{ type: 'SUPERSET', sets: 3, reps: '10', partnerReps: '12', partnerExercise: 'Curl' }, '3 × 10+12'],
      [{ type: 'ISOMETRIC', sets: 3, holdSeconds: 30 }, '3 × 30 s'],
      [{ type: 'AMRAP', durationSeconds: 300, minReps: 30 }, '5 min'],
      [{ type: 'OTHER', title: 'Movilidad' }, 'Movilidad'],
      [{ type: 'OTHER', sets: 2 }, '2 series'],
      [{ type: 'NORMAL' }, ''],
    ];
    for (const [block, chip] of chips) expect(blockChip(block)).toBe(chip);
  });

  it('adds up the effective series of the week per muscle group', () => {
    const week = weeklySetsByMuscle([
      { muscleGroup: 'Pecho', blocks: [{ type: 'WARMUP', sets: 1 }, { type: 'NORMAL', sets: 3 }] },
      { muscleGroup: 'Espalda', blocks: [{ type: 'NORMAL', sets: 4 }] },
      { muscleGroup: ' pecho ', blocks: [{ type: 'REST_PAUSE', sets: 2 }] },
      { muscleGroup: null, blocks: [{ type: 'NORMAL', sets: 2 }] },
      { muscleGroup: 'Bíceps', blocks: [{ type: 'WARMUP', sets: 1 }] },
    ]);
    expect(week.rows).toEqual([
      { muscle: 'Pecho', sets: 5 },
      { muscle: 'Espalda', sets: 4 },
      { muscle: 'Bíceps', sets: 1 },
    ]);
    expect(week.ungrouped).toBe(2);
    expect(weeklySetsByMuscle([])).toEqual({ rows: [], ungrouped: 0 });
  });
});
