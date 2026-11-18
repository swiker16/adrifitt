import { BlockType, ChainSegment, ExerciseBlock } from '../models/workout.model';

/**
 * Blocks (series types) of a routine exercise: names, colours, defaults and the Spanish texts shown in
 * the app. The routine PDF writes the same lines (backend workout/service/BlockText): keep both in step.
 */

type BlockField = Exclude<keyof ExerciseBlock, 'type' | 'title' | 'subtitle' | 'note'>;

export interface BlockTypeMeta {
  type: BlockType;
  label: string;
  /** Shown when the block has no subtitle of its own. */
  subtitle: string;
  /** Short code of its rows in the workout log ("RP 1", "S 2"…). */
  code: string;
  /** Material icon. */
  icon: string;
  /** Colour classes (styles.scss): set --blk, --blk-bg, --blk-fg and --blk-border. */
  cls: string;
  /** Fields listed in the type picker. */
  fieldsText: string;
  /** Fields of ExerciseBlock the type uses (title, subtitle and note: all of them). */
  fields: BlockField[];
}

export const BLOCK_TYPE_ORDER: BlockType[] = [
  'WARMUP', 'NORMAL', 'TOP_SET', 'BACK_OFF', 'REST_PAUSE', 'DROP_SET', 'MYO_REPS', 'CLUSTER', 'SUPERSET', 'ISOMETRIC', 'AMRAP', 'CHAINED', 'OTHER',
];

export const BLOCK_TYPES: Record<BlockType, BlockTypeMeta> = {
  WARMUP: {
    type: 'WARMUP', label: 'Aproximaciones', subtitle: 'Series de aproximación al peso de trabajo', code: 'A',
    icon: 'stairs', cls: 'blk blk-warmup', fieldsText: 'Series · Reps · RIR · Descanso',
    fields: ['sets', 'reps', 'rir', 'restSeconds'],
  },
  NORMAL: {
    type: 'NORMAL', label: 'Serie lineal', subtitle: 'Volumen y control', code: 'S',
    icon: 'fitness_center', cls: 'blk blk-normal', fieldsText: 'Series · Reps · RIR · Descanso · Tempo',
    fields: ['sets', 'reps', 'rir', 'restSeconds', 'tempoUp', 'tempoDown'],
  },
  TOP_SET: {
    type: 'TOP_SET', label: 'Top Set', subtitle: 'Serie de trabajo principal', code: 'TS',
    icon: 'workspace_premium', cls: 'blk blk-top-set', fieldsText: 'Series · Reps · Peso objetivo · RIR · Descanso',
    fields: ['sets', 'reps', 'targetWeightKg', 'rir', 'restSeconds'],
  },
  BACK_OFF: {
    type: 'BACK_OFF', label: 'Back Off', subtitle: 'Descarga después del Top Set', code: 'BO',
    icon: 'south_east', cls: 'blk blk-back-off', fieldsText: 'Series · Reps · Peso objetivo o % menos · RIR · Descanso',
    fields: ['sets', 'reps', 'targetWeightKg', 'dropPercent', 'rir', 'restSeconds'],
  },
  REST_PAUSE: {
    type: 'REST_PAUSE', label: 'Rest-pause', subtitle: 'Alta intensidad', code: 'RP',
    icon: 'pause_circle', cls: 'blk blk-rest-pause',
    fieldsText: 'Series · Mini-series · Descanso entre mini-series · Mismo peso · RIR final · Descanso',
    fields: ['sets', 'miniSets', 'miniRestSeconds', 'sameWeight', 'rirFinal', 'restSeconds'],
  },
  DROP_SET: {
    type: 'DROP_SET', label: 'Drop set', subtitle: 'Al fallo bajando el peso', code: 'DS',
    icon: 'trending_down', cls: 'blk blk-drop-set',
    fieldsText: 'Series · Reps iniciales · % de reducción · Nº de bajadas · Reps finales · Descanso',
    fields: ['sets', 'reps', 'dropPercent', 'drops', 'finalReps', 'restSeconds'],
  },
  MYO_REPS: {
    type: 'MYO_REPS', label: 'Myo-reps', subtitle: 'Activación y mini-series', code: 'MR',
    icon: 'bolt', cls: 'blk blk-myo-reps', fieldsText: 'Activación · Mini-series · Reps por mini-serie · Descanso · Series',
    fields: ['sets', 'activationReps', 'miniSetCount', 'miniReps', 'miniRestSeconds'],
  },
  CLUSTER: {
    type: 'CLUSTER', label: 'Cluster', subtitle: 'Fuerza con pausas cortas', code: 'CL',
    icon: 'scatter_plot', cls: 'blk blk-cluster',
    fieldsText: 'Series · Mini-series por serie · Reps por mini-serie · Descanso corto · Descanso largo',
    fields: ['sets', 'miniSetCount', 'miniReps', 'miniRestSeconds', 'restSeconds'],
  },
  SUPERSET: {
    type: 'SUPERSET', label: 'Superset', subtitle: 'Dos ejercicios sin descanso', code: 'SS',
    icon: 'link', cls: 'blk blk-superset', fieldsText: 'Ejercicio B · Series · Reps A · Reps B · Descanso',
    fields: ['partnerExercise', 'sets', 'reps', 'partnerReps', 'restSeconds'],
  },
  ISOMETRIC: {
    type: 'ISOMETRIC', label: 'Isométrica', subtitle: 'Mantén la contracción', code: 'ISO',
    icon: 'timer', cls: 'blk blk-isometric', fieldsText: 'Tiempo · Series · Descanso',
    fields: ['holdSeconds', 'sets', 'restSeconds'],
  },
  AMRAP: {
    type: 'AMRAP', label: 'AMRAP', subtitle: 'Máximas reps en el tiempo', code: 'AMRAP',
    icon: 'all_inclusive', cls: 'blk blk-amrap', fieldsText: 'Tiempo · Reps mínimas · Descanso',
    fields: ['durationSeconds', 'minReps', 'restSeconds'],
  },
  CHAINED: {
    type: 'CHAINED', label: 'Series encadenadas', subtitle: 'Tramos con descansos cortos', code: 'SE',
    icon: 'linear_scale', cls: 'blk blk-chained',
    fieldsText: 'Tramos (reps · descanso · carga, RIR, tempo y nota opcionales) · Carga · Descanso al terminar',
    fields: ['segments', 'sameWeight', 'restSeconds'],
  },
  OTHER: {
    type: 'OTHER', label: 'Otro', subtitle: 'Método personalizado', code: 'O',
    icon: 'tune', cls: 'blk blk-other', fieldsText: 'Campos personalizados (nombre y valor)',
    fields: ['sets', 'fields'],
  },
};

export const BLOCK_TYPE_LIST: BlockTypeMeta[] = BLOCK_TYPE_ORDER.map((t) => BLOCK_TYPES[t]);

export const MUSCLE_GROUPS = [
  'Pecho', 'Espalda', 'Hombro', 'Bíceps', 'Tríceps', 'Antebrazo', 'Cuádriceps', 'Femoral', 'Glúteo', 'Aductores',
  'Gemelo', 'Abdomen', 'Cuerpo completo', 'Cardio', 'Otro',
];

export const MAX_BLOCKS = 8;

/** Stretches of a "Series encadenadas" block (same limits as the API). */
export const MIN_SEGMENTS = 2;
export const MAX_SEGMENTS = 20;

/** Reps as the trainer writes them: "12", "8-10", "12/10/8". */
export const REPS_PATTERN = /^\s*(\d{1,3}(\s*[-/]\s*\d{1,3})*)?\s*$/;

export function blockMeta(type: BlockType | null | undefined): BlockTypeMeta {
  return BLOCK_TYPES[type ?? 'OTHER'] ?? BLOCK_TYPES.OTHER;
}

export function isWorkBlock(b: ExerciseBlock): boolean {
  return b.type !== 'WARMUP';
}

/**
 * Rows the client logs for a block: one per stretch of a "Series encadenadas" (each with its weight and
 * rest timer), else its series (a block without series counts as one).
 */
export function loggedSets(b: ExerciseBlock): number {
  if (b.type === 'CHAINED') return Math.max(1, b.segments?.length ?? 0);
  return b.sets ?? 1;
}

/** Series that are logged: the warm-ups don't count, a block without series counts as one (at least 1). */
export function workSets(blocks: ExerciseBlock[] | null | undefined): number {
  const n = (blocks ?? []).filter(isWorkBlock).reduce((sum, b) => sum + loggedSets(b), 0);
  return Math.max(1, n);
}

/** Seconds of work per series used for the time estimate (an isometric or an AMRAP lasts what it says). */
export const WORK_SECONDS_PER_SET = 45;

/**
 * Estimated seconds of a block: series × (45 s of work + rest). Warm-ups count (they take time); a block
 * without series counts as one, an isometric uses its hold time and an AMRAP its duration.
 */
export function blockSeconds(b: ExerciseBlock): number {
  if (b.type === 'CHAINED') {
    // Each stretch is a short series: its reps (~3 s each, 20 s if unknown) plus the rest after it.
    const segs = b.segments ?? [];
    const work = segs.reduce((sum, s) => {
      const reps = Number(String(s.reps ?? '').match(/\d+/)?.[0]);
      return sum + (reps ? reps * 3 : 20) + (s.restSeconds ?? 0);
    }, 0);
    return Math.max(WORK_SECONDS_PER_SET, work) + (b.restSeconds ?? 0);
  }
  const work = b.type === 'ISOMETRIC' && b.holdSeconds != null ? b.holdSeconds
    : b.type === 'AMRAP' && b.durationSeconds != null ? b.durationSeconds
    : WORK_SECONDS_PER_SET;
  return Math.max(1, b.sets ?? 1) * (work + (b.restSeconds ?? 0));
}

/** Estimated minutes of a list of exercises (a training day), rounded: "~64 min". */
export function estimatedMinutes(exercises: { blocks?: ExerciseBlock[] | null }[]): number {
  const seconds = exercises.reduce((sum, e) => sum + (e.blocks ?? []).reduce((s, b) => s + blockSeconds(b), 0), 0);
  return Math.round(seconds / 60);
}

/** Starting values of a new block of that type. */
export function defaultBlock(type: BlockType): ExerciseBlock {
  switch (type) {
    case 'WARMUP': return { type, sets: 1, reps: '12', rir: 3, restSeconds: 90 };
    case 'NORMAL': return { type, sets: 3, reps: '10', rir: 2, restSeconds: 90 };
    case 'TOP_SET': return { type, sets: 1, reps: '5', rir: 1, restSeconds: 180 };
    case 'BACK_OFF': return { type, sets: 3, reps: '8', dropPercent: 10, rir: 2, restSeconds: 120 };
    case 'REST_PAUSE':
      return { type, sets: 2, miniSets: [5, 5, 5], miniRestSeconds: 15, sameWeight: true, rirFinal: 0, restSeconds: 120 };
    case 'DROP_SET':
      return { type, sets: 2, reps: '10', dropPercent: 20, drops: 2, finalReps: 'al fallo', restSeconds: 90 };
    case 'MYO_REPS': return { type, sets: 1, activationReps: '12-15', miniSetCount: 4, miniReps: '3-5', miniRestSeconds: 5 };
    case 'CLUSTER': return { type, sets: 3, miniSetCount: 4, miniReps: '3', miniRestSeconds: 15, restSeconds: 120 };
    case 'SUPERSET': return { type, partnerExercise: '', sets: 3, reps: '10', partnerReps: '12', restSeconds: 90 };
    case 'ISOMETRIC': return { type, holdSeconds: 30, sets: 3, restSeconds: 60 };
    case 'AMRAP': return { type, durationSeconds: 300, minReps: 30, restSeconds: 120 };
    case 'CHAINED':
      return {
        type, restSeconds: 120,
        segments: [{ reps: '10', restSeconds: 10 }, { reps: '3', restSeconds: 15 }, { reps: '8' }],
      };
    case 'OTHER': return { type, fields: [{ label: '', value: '' }] };
  }
}

/** Only the fields the block's type uses, without empty values (what the API stores). */
export function cleanBlock(b: ExerciseBlock): ExerciseBlock {
  const meta = blockMeta(b.type);
  const out: ExerciseBlock = { type: b.type };
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  if (text(b.title)) out.title = text(b.title);
  if (text(b.subtitle)) out.subtitle = text(b.subtitle);
  for (const f of meta.fields) {
    const v = b[f];
    if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) continue;
    if (Array.isArray(v) && v.length === 0) continue;
    (out as unknown as Record<string, unknown>)[f] = typeof v === 'string' ? v.trim() : v;
  }
  if (out.segments) {
    out.segments = cleanSegments(out.segments, out.sameWeight === true);
    if (!out.segments.length) delete out.segments;
  }
  if (out.fields) {
    out.fields = out.fields
      .filter((f) => (f.label ?? '').trim() !== '')
      .map((f) => ({ label: f.label.trim(), value: (f.value ?? '').trim() || null }));
    if (!out.fields.length) delete out.fields;
  }
  if (text(b.note)) out.note = text(b.note);
  return out;
}

/**
 * Stretches as the API stores them: texts trimmed (reps without spaces), empty values out, no rest after
 * the last one, and with the same load throughout only the first stretch keeps one.
 */
export function cleanSegments(segments: ChainSegment[], sameWeight: boolean): ChainSegment[] {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  return segments.filter(Boolean).map((s, i, all) => {
    const out: ChainSegment = { reps: String(s.reps ?? '').replace(/\s+/g, '') };
    const rest = i < all.length - 1 ? num(s.restSeconds) : null;
    const load = sameWeight && i > 0 ? null : text(s.load);
    if (rest != null) out.restSeconds = rest;
    if (load) out.load = load;
    if (num(s.rir) != null) out.rir = num(s.rir);
    if (num(s.tempoUp) != null) out.tempoUp = num(s.tempoUp);
    if (num(s.tempoDown) != null) out.tempoDown = num(s.tempoDown);
    if (text(s.note)) out.note = text(s.note);
    return out;
  });
}

// ── Texts ─────────────────────────────────────────────────────────────────

/** Rest between series: "90 s" up to two minutes, then "3 min", "2 min 30 s". */
export function restText(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  return seconds <= 120 ? `${seconds} s` : minutes(seconds);
}

/** A length of time: "45 s", "5 min", "1 min 30 s". */
export function durationText(seconds: number | null | undefined): string {
  if (seconds == null) return '';
  return seconds < 60 ? `${seconds} s` : minutes(seconds);
}

function minutes(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

function series(sets: number | null | undefined): string | null {
  return sets == null ? null : `${sets} ${sets === 1 ? 'serie' : 'series'}`;
}

function setsReps(sets: number | null | undefined, reps: string | null | undefined): string | null {
  if (sets != null && reps) return `${sets} × ${reps}`;
  return reps ? `${reps} reps` : series(sets);
}

function tempo(up: number | null | undefined, down: number | null | undefined): string | null {
  if (up == null && down == null) return null;
  return `tempo ${up != null ? up + '″↑' : ''} ${down != null ? down + '″↓' : ''}`.trim();
}

/** "100 kg", "82,5 kg". */
export function kgText(kg: number | null | undefined): string | null {
  return kg == null ? null : `${Number(kg).toLocaleString('es-ES', { maximumFractionDigits: 2 })} kg`;
}

/** A Back Off's load: its weight, else the % it drops from the Top Set ("−10 % del Top Set"). */
function backOffLoad(b: ExerciseBlock): string | null {
  return kgText(b.targetWeightKg) ?? (b.dropPercent != null ? `−${b.dropPercent} % del Top Set` : null);
}

function has(s: string | null | undefined): s is string {
  return !!s && s.trim() !== '';
}

/** "misma carga" / "carga variable" (nothing when the trainer didn't say). */
function loadText(sameWeight: boolean | null | undefined): string | null {
  return sameWeight == null ? null : sameWeight ? 'misma carga' : 'carga variable';
}

/**
 * The stretches of a chain in one line (same as the PDF): reps, any load / RIR / tempo, and the rest
 * after it in brackets: "10 (10 s) → 3 @ 50 kg (15 s) → 8 RIR 1".
 */
export function chainText(segments: ChainSegment[] | null | undefined): string | null {
  if (!segments?.length) return null;
  return segments
    .map((s, i) => {
      let t = has(s.reps) ? s.reps.trim() : '?';
      if (has(s.load)) t += ` @ ${s.load.trim()}`;
      if (s.rir != null) t += ` RIR ${s.rir}`;
      const tp = tempo(s.tempoUp, s.tempoDown);
      if (tp) t += ` ${tp}`;
      if (i < segments.length - 1 && s.restSeconds != null) t += ` (${restText(s.restSeconds)})`;
      return t;
    })
    .join(' → ');
}

/** One stretch as the client reads it: its reps, then only what the trainer filled in. */
export interface SegmentView {
  reps: string;
  /** "60 kg", "RIR 2", "Tempo 3″ ↑ · 1″ ↓". */
  extras: string[];
  note: string | null;
  /** "10 s" after it; null when not set (or the last one). */
  rest: string | null;
  last: boolean;
}

export function segmentViews(segments: ChainSegment[] | null | undefined): SegmentView[] {
  const list = segments ?? [];
  return list.map((s, i) => {
    const last = i === list.length - 1;
    const extras: string[] = [];
    if (has(s.load)) extras.push(s.load.trim());
    if (s.rir != null) extras.push(`RIR ${s.rir}`);
    if (s.tempoUp != null || s.tempoDown != null) {
      extras.push('Tempo ' + [s.tempoUp != null ? `${s.tempoUp}″ ↑` : '', s.tempoDown != null ? `${s.tempoDown}″ ↓` : '']
        .filter(Boolean).join(' · '));
    }
    const n = has(s.reps) ? s.reps.trim() : '';
    return {
      reps: n ? `${n} ${n === '1' ? 'repetición' : 'repeticiones'}` : 'Repeticiones sin indicar',
      extras,
      note: has(s.note) ? s.note.trim() : null,
      rest: !last && s.restSeconds != null ? restText(s.restSeconds) : null,
      last,
    };
  });
}

/** The block's title, else its type ("Superset con Curl martillo" for a superset without title). */
export function blockLabel(b: ExerciseBlock): string {
  if (has(b.title)) return b.title.trim();
  if (b.type === 'SUPERSET' && has(b.partnerExercise)) return `Superset con ${b.partnerExercise.trim()}`;
  return blockMeta(b.type).label;
}

/** The block's subtitle, else the type's ("Alta intensidad · Mismo peso"…). */
export function blockSubtitle(b: ExerciseBlock): string {
  if (has(b.subtitle)) return b.subtitle.trim();
  const meta = blockMeta(b.type);
  if (b.type === 'CHAINED' && b.sameWeight != null) return `${meta.subtitle} · ${b.sameWeight ? 'Misma carga' : 'Carga variable'}`;
  return b.type === 'REST_PAUSE' && b.sameWeight ? `${meta.subtitle} · Mismo peso` : meta.subtitle;
}

/** Everything but the label: "2 × 12 · RIR 1 · tempo 2″↑ 5″↓ · 120 s". */
export function blockDetails(b: ExerciseBlock): string {
  const p: (string | null)[] = [];
  const rest = b.restSeconds != null ? restText(b.restSeconds) : null;
  switch (b.type) {
    case 'WARMUP':
      p.push(setsReps(b.sets, b.reps), b.rir != null ? `RIR ${b.rir}` : null, rest);
      break;
    case 'NORMAL':
      p.push(setsReps(b.sets, b.reps), b.rir != null ? `RIR ${b.rir}` : null, tempo(b.tempoUp, b.tempoDown), rest);
      break;
    case 'TOP_SET':
      p.push(setsReps(b.sets, b.reps), kgText(b.targetWeightKg), b.rir != null ? `RIR ${b.rir}` : null, rest);
      break;
    case 'BACK_OFF':
      p.push(
        setsReps(b.sets, b.reps), kgText(b.targetWeightKg),
        b.dropPercent != null ? `−${b.dropPercent} % del Top Set` : null, b.rir != null ? `RIR ${b.rir}` : null, rest,
      );
      break;
    case 'REST_PAUSE':
      p.push(
        series(b.sets),
        b.miniSets?.length ? `${b.miniSets.join('+')} reps` : null,
        b.miniRestSeconds != null ? `${b.miniRestSeconds} s entre mini-series` : null,
        b.sameWeight ? 'mismo peso' : null,
        b.rirFinal != null ? `RIR final ${b.rirFinal}` : null,
        rest,
      );
      break;
    case 'DROP_SET':
      p.push(
        setsReps(b.sets, b.reps),
        b.dropPercent != null ? `−${b.dropPercent} %${b.drops != null ? ' × ' + b.drops : ''}` : null,
        has(b.finalReps) ? `reps finales ${b.finalReps.trim()}` : null,
        rest,
      );
      break;
    case 'MYO_REPS':
      p.push(
        b.sets != null && b.sets > 1 ? series(b.sets) : null,
        has(b.activationReps) ? `activación ${b.activationReps}` : null,
        b.miniSetCount != null && has(b.miniReps)
          ? `${b.miniSetCount} × ${b.miniReps}`
          : b.miniSetCount != null
            ? `${b.miniSetCount} mini-series`
            : has(b.miniReps) ? `${b.miniReps} reps por mini-serie` : null,
        b.miniRestSeconds != null ? `${b.miniRestSeconds} s` : null,
      );
      break;
    case 'CLUSTER':
      p.push(
        series(b.sets),
        b.miniSetCount != null && has(b.miniReps)
          ? `${b.miniSetCount} × ${b.miniReps} reps`
          : has(b.miniReps) ? `${b.miniReps} reps por mini-serie` : null,
        b.miniRestSeconds != null && rest
          ? `${b.miniRestSeconds} s / ${rest}`
          : b.miniRestSeconds != null ? `${b.miniRestSeconds} s entre mini-series` : rest,
      );
      break;
    case 'SUPERSET': {
      if (has(b.title) && has(b.partnerExercise)) p.push(`con ${b.partnerExercise.trim()}`);
      const reps = has(b.reps) && has(b.partnerReps) ? `${b.reps} + ${b.partnerReps}` : has(b.reps) ? b.reps : b.partnerReps;
      p.push(setsReps(b.sets, reps), rest);
      break;
    }
    case 'ISOMETRIC':
      p.push(b.holdSeconds != null ? `${b.sets != null ? b.sets + ' × ' : ''}${b.holdSeconds} s` : series(b.sets), rest);
      break;
    case 'AMRAP':
      p.push(
        b.durationSeconds != null ? durationText(b.durationSeconds) : null,
        b.minReps != null ? `mín. ${b.minReps} reps` : null,
        rest,
      );
      break;
    case 'CHAINED':
      p.push(chainText(b.segments), loadText(b.sameWeight), rest ? `${rest} al terminar` : null);
      break;
    case 'OTHER':
      p.push(series(b.sets));
      for (const f of b.fields ?? []) p.push(has(f.value) ? `${f.label}: ${f.value.trim()}` : f.label);
      break;
  }
  return p.filter((x): x is string => has(x)).join(' · ');
}

/** "Aproximaciones: 1 × 12 · RIR 1 · 90 s" (same line as the PDF). */
export function blockSummary(b: ExerciseBlock): string {
  const details = blockDetails(b);
  return details ? `${blockLabel(b)}: ${details}` : blockLabel(b);
}

/** Short text of a block with its code, for chips (done exercise in Mi rutina, next exercise in Registrar entreno): "C 1 × 12", "RP 2 · 5+5+5", "S 2 × 8-10". */
export function blockCodeChip(b: ExerciseBlock): string {
  const meta = blockMeta(b.type);
  const txt = (v: string | null | undefined) => (v ?? '').trim();
  const setsReps = (sets: number | null | undefined, reps: string) =>
    sets != null && reps ? `${sets} × ${reps}` : reps || (sets != null ? String(sets) : '');
  const join = (sep: string, ...parts: (string | number | null | undefined | false)[]) =>
    parts.filter((p) => p !== null && p !== undefined && p !== false && p !== '').join(sep);
  let detail = '';
  switch (b.type) {
    case 'WARMUP':
    case 'NORMAL':
    case 'DROP_SET':
      detail = setsReps(b.sets, txt(b.reps));
      break;
    case 'TOP_SET':
    case 'BACK_OFF':
      detail = join(' @ ', setsReps(b.sets, txt(b.reps)), kgText(b.targetWeightKg));
      break;
    case 'REST_PAUSE':
      detail = join(' · ', b.sets, b.miniSets?.length ? b.miniSets.join('+') : null);
      break;
    case 'MYO_REPS':
      detail = join(' + ', txt(b.activationReps), b.miniSetCount != null && txt(b.miniReps) ? `${b.miniSetCount}×${txt(b.miniReps)}` : null);
      break;
    case 'CLUSTER':
      detail = join(' · ', b.sets, b.miniSetCount != null && txt(b.miniReps) ? `${b.miniSetCount}×${txt(b.miniReps)}` : null);
      break;
    case 'SUPERSET': {
      const a = txt(b.reps);
      const p = txt(b.partnerReps);
      detail = setsReps(b.sets, a && p ? `${a}+${p}` : a || p);
      break;
    }
    case 'ISOMETRIC':
      detail = b.holdSeconds != null ? `${b.sets != null ? b.sets + ' × ' : ''}${b.holdSeconds} s` : setsReps(b.sets, '');
      break;
    case 'AMRAP':
      detail = durationText(b.durationSeconds);
      break;
    case 'CHAINED':
      detail = b.segments?.length ? b.segments.map((s) => txt(s.reps)).join('+') : '';
      break;
    case 'OTHER':
      return join(' ', blockLabel(b), b.sets);
  }
  return join(' ', meta.code, detail);
}

/**
 * Short text of a block for the chips of a folded exercise in the editor ("1 × 12", "2 · 5+5+5",
 * "12-15 + 4 × 3-5"); the code ("C", "RP"…) goes apart. Empty when the block has nothing to show yet.
 */
export function blockChip(b: ExerciseBlock): string {
  const sr = (sets: number | null | undefined, reps: string | null | undefined): string =>
    sets != null && has(reps) ? `${sets} × ${reps.trim()}` : has(reps) ? reps.trim() : sets != null ? String(sets) : '';
  const join = (...parts: (string | null | undefined | false)[]) => parts.filter((p): p is string => has(p || null)).join(' · ');
  switch (b.type) {
    case 'WARMUP':
    case 'NORMAL':
      return sr(b.sets, b.reps);
    case 'TOP_SET':
      return join(sr(b.sets, b.reps), kgText(b.targetWeightKg));
    case 'BACK_OFF':
      return join(sr(b.sets, b.reps), backOffLoad(b));
    case 'REST_PAUSE':
      return join(b.sets != null && String(b.sets), b.miniSets?.length ? b.miniSets.join('+') : null);
    case 'DROP_SET':
      return join(sr(b.sets, b.reps), b.dropPercent != null && `−${b.dropPercent} %`);
    case 'MYO_REPS': {
      const mini = b.miniSetCount != null && has(b.miniReps) ? `${b.miniSetCount} × ${b.miniReps.trim()}` : null;
      return [has(b.activationReps) ? b.activationReps.trim() : null, mini].filter(Boolean).join(' + ');
    }
    case 'CLUSTER':
      return join(b.sets != null && String(b.sets), b.miniSetCount != null && has(b.miniReps) ? `${b.miniSetCount} × ${b.miniReps.trim()}` : null);
    case 'SUPERSET':
      return sr(b.sets, has(b.reps) && has(b.partnerReps) ? `${b.reps.trim()}+${b.partnerReps.trim()}` : has(b.reps) ? b.reps : b.partnerReps);
    case 'ISOMETRIC':
      return b.holdSeconds != null ? `${b.sets != null ? b.sets + ' × ' : ''}${b.holdSeconds} s` : b.sets != null ? String(b.sets) : '';
    case 'AMRAP':
      return durationText(b.durationSeconds);
    case 'CHAINED':
      return b.segments?.length ? b.segments.map((s) => (s.reps ?? '').trim()).join('+') : '';
    case 'OTHER':
      return has(b.title) ? b.title.trim() : series(b.sets) ?? '';
  }
}

/** Effective series of the week for one muscle group. */
export interface MuscleSets {
  muscle: string;
  sets: number;
}

/**
 * Effective series per muscle group of a whole routine (each training day once a week): the sum of
 * `workSets` of its exercises, most first. Groups are matched without caring about case or spaces;
 * exercises without a group are counted apart (`ungrouped`).
 */
export function weeklySetsByMuscle(
  exercises: { muscleGroup?: string | null; blocks?: ExerciseBlock[] | null }[],
): { rows: MuscleSets[]; ungrouped: number } {
  const byKey = new Map<string, MuscleSets>();
  let ungrouped = 0;
  for (const e of exercises) {
    const sets = workSets(e.blocks);
    const muscle = (e.muscleGroup ?? '').trim();
    if (!muscle) {
      ungrouped += sets;
      continue;
    }
    const key = muscle.toLocaleLowerCase('es');
    const row = byKey.get(key);
    if (row) row.sets += sets;
    else byKey.set(key, { muscle, sets });
  }
  const rows = [...byKey.values()].sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle, 'es'));
  return { rows, ungrouped };
}

// ── Display of a block card ───────────────────────────────────────────────

export interface BlockView {
  label: string;
  subtitle: string;
  cls: string;
  icon: string;
  /** "2 series" badge (none for blocks without series, like an AMRAP). */
  badge: string | null;
  /** Big line, shown as separated segments ("12 reps | RIR 1"). */
  main: string[];
  /** Small icon before the big line (timer for rest-pause, isometric, AMRAP). */
  mainIcon: string | null;
  /** Secondary lines under the big one. */
  subs: string[];
  /** Footer: tempo and rest between series. */
  tempo: string | null;
  rest: string | null;
  /** Series encadenadas: one numbered row per stretch (empty for other types). */
  segments: SegmentView[];
}

export function blockView(b: ExerciseBlock): BlockView {
  const meta = blockMeta(b.type);
  const v: BlockView = {
    label: blockLabel(b), subtitle: blockSubtitle(b), cls: meta.cls, icon: meta.icon,
    badge: series(b.sets), main: [], mainIcon: null, subs: [], tempo: null,
    rest: b.restSeconds != null ? restText(b.restSeconds) : null, segments: [],
  };
  const push = (arr: string[], ...items: (string | null | undefined | false)[]) =>
    items.forEach((i) => { if (i) arr.push(i); });
  switch (b.type) {
    case 'WARMUP':
      push(v.main, b.sets != null && has(b.reps) ? `${b.sets} × ${b.reps}` : has(b.reps) ? `${b.reps} reps` : null,
        b.rir != null && `RIR ${b.rir}`, v.rest && `Descanso ${v.rest}`);
      v.rest = null;
      break;
    case 'NORMAL':
      push(v.main, has(b.reps) && `${b.reps} reps`, b.rir != null && `RIR ${b.rir}`);
      if (b.tempoUp != null || b.tempoDown != null) {
        v.tempo = [b.tempoUp != null ? `${b.tempoUp}″ ↑` : '', b.tempoDown != null ? `${b.tempoDown}″ ↓` : '']
          .filter(Boolean).join(' · ');
      }
      break;
    case 'TOP_SET':
      push(v.main, has(b.reps) && `${b.reps} reps`, kgText(b.targetWeightKg), b.rir != null && `RIR ${b.rir}`);
      if (b.targetWeightKg == null) push(v.subs, 'Tu serie más pesada del ejercicio');
      break;
    case 'BACK_OFF':
      push(v.main, has(b.reps) && `${b.reps} reps`, backOffLoad(b), b.rir != null && `RIR ${b.rir}`);
      if (b.targetWeightKg != null && b.dropPercent != null) push(v.subs, `−${b.dropPercent} % respecto al Top Set`);
      break;
    case 'REST_PAUSE':
      v.mainIcon = 'timer';
      push(v.main, b.miniSets?.length ? `${b.miniSets.join(' + ')} reps` : null);
      push(v.subs, [b.miniRestSeconds != null ? `${b.miniRestSeconds} s entre mini-series` : '', b.sameWeight ? 'Mismo peso' : '']
        .filter(Boolean).join(' · '), b.rirFinal != null && `RIR final ${b.rirFinal}`);
      break;
    case 'DROP_SET':
      push(v.main, has(b.reps) && `${b.reps} reps`,
        b.dropPercent != null && `−${b.dropPercent} %${b.drops != null ? ' × ' + b.drops : ''}`);
      push(v.subs, has(b.finalReps) && `Reps finales: ${b.finalReps.trim()}`);
      break;
    case 'MYO_REPS':
      push(v.main, has(b.activationReps) && `Activación ${b.activationReps} reps`);
      push(v.subs,
        b.miniSetCount != null && has(b.miniReps) ? `${b.miniSetCount} mini-series × ${b.miniReps} reps`
          : b.miniSetCount != null ? `${b.miniSetCount} mini-series` : has(b.miniReps) && `${b.miniReps} reps por mini-serie`,
        b.miniRestSeconds != null && `${b.miniRestSeconds} s entre mini-series`);
      break;
    case 'CLUSTER':
      push(v.main, b.miniSetCount != null && has(b.miniReps) ? `${b.miniSetCount} × ${b.miniReps} reps`
        : has(b.miniReps) && `${b.miniReps} reps por mini-serie`);
      push(v.subs, b.miniSetCount != null && 'Mini-series por serie',
        b.miniRestSeconds != null && `${b.miniRestSeconds} s entre mini-series`);
      break;
    case 'SUPERSET':
      push(v.main, has(b.reps) && `A: ${b.reps} reps`, has(b.partnerReps) && `B: ${b.partnerReps} reps`);
      push(v.subs, has(b.partnerExercise) && has(b.title) && `Con ${b.partnerExercise.trim()}`);
      break;
    case 'ISOMETRIC':
      v.mainIcon = 'timer';
      push(v.main, b.holdSeconds != null && `${b.holdSeconds} s de contracción`);
      break;
    case 'AMRAP':
      v.mainIcon = 'timer';
      push(v.main, b.durationSeconds != null && durationText(b.durationSeconds), b.minReps != null && `mín. ${b.minReps} reps`);
      break;
    case 'CHAINED': {
      const n = b.segments?.length ?? 0;
      v.badge = n ? `${n} ${n === 1 ? 'tramo' : 'tramos'}` : null;
      v.segments = segmentViews(b.segments);
      // Said once for the whole chain; "carga variable" is what the stretches' own loads show.
      push(v.subs, b.sameWeight === true && 'Misma carga en todos los tramos');
      if (v.rest) v.rest = `${v.rest} al terminar`;
      break;
    }
    case 'OTHER':
      for (const f of b.fields ?? []) push(v.subs, has(f.value) ? `${f.label}: ${f.value.trim()}` : f.label);
      break;
  }
  return v;
}

// ── Workout log rows ──────────────────────────────────────────────────────

export interface SetSlot {
  /** "RP", "S"… (null: plain "Serie"). */
  code: string | null;
  /** Number within its code (RP 1, RP 2, S 1…). */
  index: number;
  block: ExerciseBlock | null;
  /** Target reps of that row for the input placeholder ("12", "8-10"…). */
  reps: string | null;
  /** Series encadenadas: the stretch of this row and whether it is the chain's last one. */
  segment?: ChainSegment | null;
  lastSegment?: boolean;
}

/**
 * One slot per logged row: the working blocks expanded in order (RP 1, RP 2, S 1, S 2…; a chain gives one
 * row per stretch: SE 1, SE 2…). Always
 * `total` slots (the series the server counts), padded with plain "Serie n" if needed.
 */
export function setSlots(blocks: ExerciseBlock[] | null | undefined, total: number): SetSlot[] {
  const slots: SetSlot[] = [];
  const perCode = new Map<string, number>();
  for (const b of (blocks ?? []).filter(isWorkBlock)) {
    const code = blockMeta(b.type).code;
    const rows = loggedSets(b);
    for (let i = 0; i < rows; i++) {
      const n = (perCode.get(code) ?? 0) + 1;
      perCode.set(code, n);
      const segment = b.type === 'CHAINED' ? b.segments?.[i] ?? null : null;
      slots.push(segment
        ? { code, index: n, block: b, reps: has(segment.reps) ? segment.reps.trim() : null, segment, lastSegment: i === rows - 1 }
        : { code, index: n, block: b, reps: rowReps(b, i) });
    }
  }
  const out = slots.slice(0, total);
  for (let i = out.length; i < total; i++) out.push({ code: null, index: i + 1, block: null, reps: null });
  return out;
}

function rowReps(b: ExerciseBlock, i: number): string | null {
  const nth = (r: string | null | undefined) => {
    if (!has(r)) return null;
    const parts = r.split('/');
    return parts.length > 1 ? parts[Math.min(i, parts.length - 1)].trim() : r.trim();
  };
  switch (b.type) {
    case 'REST_PAUSE': return b.miniSets?.length ? String(b.miniSets.reduce((s, n) => s + n, 0)) : null;
    case 'MYO_REPS': return nth(b.activationReps);
    case 'CLUSTER': {
      const per = Number(String(b.miniReps ?? '').match(/\d+/)?.[0]);
      return b.miniSetCount != null && per ? String(b.miniSetCount * per) : null;
    }
    case 'AMRAP': return b.minReps != null ? String(b.minReps) : null;
    case 'ISOMETRIC':
    case 'OTHER': return null;
    default: return nth(b.reps);
  }
}
