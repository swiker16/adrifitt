import { ExerciseBlock } from '../models/workout.model';
import {
  BLOCK_TYPE_LIST,
  blockChip,
  blockSeconds,
  blockSummary,
  blockView,
  chainText,
  cleanBlock,
  defaultBlock,
  estimatedMinutes,
  restText,
  setSlots,
  weeklySetsByMuscle,
  workSets,
} from './blocks';

/** The real example: 10, 3, 8, 3, 6 and 8 reps with 10, 15, 10, 15 and 30 s between them. */
const CHAIN = [
  { reps: '10', restSeconds: 10 }, { reps: '3', restSeconds: 15 }, { reps: '8', restSeconds: 10 },
  { reps: '3', restSeconds: 15 }, { reps: '6', restSeconds: 30 }, { reps: '8' },
];

/** Same lines as the routine PDF (backend BlockTextTest): keep both in step. */
describe('blocks', () => {
  it('describes every type like the PDF', () => {
    const lines: [ExerciseBlock, string][] = [
      [{ type: 'WARMUP', sets: 1, reps: '12', rir: 1, restSeconds: 90 }, 'Aproximaciones: 1 × 12 · RIR 1 · 90 s'],
      [
        { type: 'REST_PAUSE', sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15, sameWeight: true, rirFinal: 0 },
        'Rest-pause: 2 series · 5+5+5 reps · 15 s entre mini-series · mismo peso · RIR final 0',
      ],
      [
        { type: 'NORMAL', sets: 2, reps: '12', rir: 1, tempoUp: 2, tempoDown: 5, restSeconds: 120 },
        'Serie lineal: 2 × 12 · RIR 1 · tempo 2″↑ 5″↓ · 120 s',
      ],
      [{ type: 'TOP_SET', sets: 1, reps: '5', targetWeightKg: 120, rir: 1, restSeconds: 180 }, 'Top Set: 1 × 5 · 120 kg · RIR 1 · 3 min'],
      [
        { type: 'BACK_OFF', sets: 3, reps: '8', targetWeightKg: 102.5, dropPercent: 15, restSeconds: 120 },
        'Back Off: 3 × 8 · 102,5 kg · −15 % del Top Set · 120 s',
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
      [
        { type: 'CHAINED', segments: CHAIN, sameWeight: true, restSeconds: 120 },
        'Series encadenadas: 10 (10 s) → 3 (15 s) → 8 (10 s) → 3 (15 s) → 6 (30 s) → 8 · misma carga · 120 s al terminar',
      ],
      [
        { type: 'CHAINED', segments: [{ reps: '10', load: '60 kg', rir: 2, restSeconds: 10 }, { reps: '6', load: '50 kg', tempoUp: 1, tempoDown: 3 }], sameWeight: false },
        'Series encadenadas: 10 @ 60 kg RIR 2 (10 s) → 6 @ 50 kg tempo 1″↑ 3″↓ · carga variable',
      ],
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
    expect(BLOCK_TYPE_LIST.length).toBe(13);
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
      [{ type: 'CHAINED', segments: CHAIN }, '10+3+8+3+6+8'],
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

  describe('series encadenadas', () => {
    it('counts and logs one row per stretch, each with its reps', () => {
      const blocks: ExerciseBlock[] = [{ type: 'WARMUP', sets: 1 }, { type: 'CHAINED', segments: CHAIN }, { type: 'NORMAL', sets: 2, reps: '12' }];
      expect(workSets(blocks)).toBe(8);
      const slots = setSlots(blocks, 8);
      expect(slots.map((s) => `${s.code} ${s.index}`)).toEqual(['SE 1', 'SE 2', 'SE 3', 'SE 4', 'SE 5', 'SE 6', 'S 1', 'S 2']);
      expect(slots.map((s) => s.reps)).toEqual(['10', '3', '8', '3', '6', '8', '12', '12']);
      expect(slots.slice(0, 6).map((s) => s.segment?.restSeconds ?? null)).toEqual([10, 15, 10, 15, 30, null]);
      expect(slots.map((s) => !!s.lastSegment)).toEqual([false, false, false, false, false, true, false, false]);
    });

    it('keeps the stretches in order, drops empty values and the rest after the last one', () => {
      const clean = cleanBlock({
        type: 'CHAINED', sameWeight: null, restSeconds: 90, sets: 3, reps: '12',
        segments: [
          { reps: ' 10 ', restSeconds: 10, load: ' ', note: '' },
          { reps: '3', restSeconds: 15, load: '50 kg', rir: 1, tempoUp: null },
          { reps: '8', restSeconds: 45, note: ' pausa abajo ' },
        ],
      });
      expect(clean).toEqual({
        type: 'CHAINED', restSeconds: 90,
        segments: [{ reps: '10', restSeconds: 10 }, { reps: '3', restSeconds: 15, load: '50 kg', rir: 1 }, { reps: '8', note: 'pausa abajo' }],
      });
    });

    it('with the same load throughout, only the first stretch keeps one', () => {
      const clean = cleanBlock({ type: 'CHAINED', sameWeight: true, segments: [{ reps: '10', load: '60 kg' }, { reps: '3', load: '40 kg' }] });
      expect(clean).toEqual({ type: 'CHAINED', sameWeight: true, segments: [{ reps: '10', load: '60 kg' }, { reps: '3' }] });
      expect(cleanBlock({ type: 'CHAINED', sameWeight: false, segments: CHAIN }).sameWeight).toBeFalse();
    });

    it('shows each stretch with its rest, only what is set, and marks the last one', () => {
      const v = blockView({ type: 'CHAINED', segments: [...CHAIN.slice(0, 5), { reps: '8', load: '40 kg', rir: 0, note: 'al fallo técnico' }], restSeconds: 120 });
      expect(v.label).toBe('Series encadenadas');
      expect(v.badge).toBe('6 tramos');
      expect(v.rest).toBe('120 s al terminar');
      expect(v.segments.map((s) => s.reps)).toEqual(
        ['10 repeticiones', '3 repeticiones', '8 repeticiones', '3 repeticiones', '6 repeticiones', '8 repeticiones']);
      expect(v.segments.map((s) => s.rest)).toEqual(['10 s', '15 s', '10 s', '15 s', '30 s', null]);
      expect(v.segments.map((s) => s.last)).toEqual([false, false, false, false, false, true]);
      expect(v.segments[0].extras).toEqual([]);
      expect(v.segments[0].note).toBeNull();
      expect(v.segments[5].extras).toEqual(['40 kg', 'RIR 0']);
      expect(v.segments[5].note).toBe('al fallo técnico');
      expect(v.subs).toEqual([]);
      expect(blockView({ type: 'CHAINED', segments: CHAIN, sameWeight: true }).subs).toEqual(['Misma carga en todos los tramos']);
    });

    it('defaults to three stretches and estimates its time from reps and rests', () => {
      const d = defaultBlock('CHAINED');
      expect(d.segments?.length).toBe(3);
      expect(chainText(d.segments)).toBe('10 (10 s) → 3 (15 s) → 8');
      // (10 + 3 + 8 + 3 + 6 + 8) reps × 3 s + 80 s of rests + 120 s at the end.
      expect(blockSeconds({ type: 'CHAINED', segments: CHAIN, restSeconds: 120 })).toBe(38 * 3 + 80 + 120);
    });
  });

  it('Top Set and Back Off: logged rows with their codes, target weight and chips', () => {
    const blocks: ExerciseBlock[] = [
      { type: 'WARMUP', sets: 2, reps: '5' },
      { type: 'TOP_SET', sets: 1, reps: '5', targetWeightKg: 120 },
      { type: 'BACK_OFF', sets: 2, reps: '8', dropPercent: 10 },
    ];
    expect(workSets(blocks)).toBe(3);
    expect(setSlots(blocks, 3).map((s) => `${s.code} ${s.index} ${s.reps}`)).toEqual(['TS 1 5', 'BO 1 8', 'BO 2 8']);
    expect(blockChip(blocks[1])).toBe('1 × 5 · 120 kg');
    expect(blockChip(blocks[2])).toBe('2 × 8 · −10 % del Top Set');
    expect(blockView(blocks[1]).main).toEqual(['5 reps', '120 kg']);
    expect(blockView(blocks[2]).main).toEqual(['8 reps', '−10 % del Top Set']);
    expect(cleanBlock({ type: 'TOP_SET', sets: 1, reps: '5', targetWeightKg: 100, dropPercent: 10, tempoUp: 2 }))
      .toEqual({ type: 'TOP_SET', sets: 1, reps: '5', targetWeightKg: 100 });
  });
});
