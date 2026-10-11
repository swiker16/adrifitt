import { ExerciseBlock } from '../../../shared/models/workout.model';

/** Circumference of the rest ring (r = 27 in a 64 × 64 box). */
export const REST_RING = 2 * Math.PI * 27;

/** Weight as the app writes it: "62,5", "60". */
export function fmtKg(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '').replace('.', ',');
}

/** Clock of the session / rest: "4:05", "18:42", "1:02:09". */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Rest after a row, from what the trainer wrote: its block's rest, else the exercise's, else the only rest
 * the block has (the one between mini-series of a rest-pause / cluster / myo-reps, a "Descanso" field of an
 * "Otro" block). Null when there is none at all (the app doesn't make one up: the card counts the time).
 */
export function restSecondsOf(block: ExerciseBlock | null, exerciseRest: number | null | undefined): number | null {
  return block?.restSeconds ?? exerciseRest ?? miniRestSecondsOf(block) ?? customRestOf(block);
}

/** "Descanso: 15 s", "Descanso 1:30", "Descanso: 2 min" in the fields of an "Otro" block, in seconds. */
function customRestOf(block: ExerciseBlock | null): number | null {
  if (block?.type !== 'OTHER') return null;
  const f = (block.fields ?? []).find((x) => /descans/i.test(x.label ?? '') && (x.value ?? '').trim() !== '');
  return f ? secondsIn(f.value!) : null;
}

/** Seconds in a short text: "15", "15 s", "15″", "1:30", "2 min", "1 min 30 s"; null if it says no time. */
export function secondsIn(text: string): number | null {
  const t = text.trim().toLowerCase().replace(',', '.').replace(/''/g, '"');
  const clock = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const min = /(\d+(?:\.\d+)?)\s*(?:min|m\b|['’′])/.exec(t);
  const sec = /(\d+)\s*(?:s\b|seg|["”″]|$)/.exec(min ? t.slice(min.index + min[0].length) : t);
  if (!min && !sec) return null;
  const total = Math.round((min ? Number(min[1]) * 60 : 0) + (sec ? Number(sec[1]) : 0));
  return total > 0 && total <= 900 ? total : null;
}

/**
 * Rest between the mini-series of a row (rest-pause, cluster, myo-reps): the client times it inside the
 * series, before ticking the row. Null for other blocks or without a time.
 */
export function miniRestSecondsOf(block: ExerciseBlock | null): number | null {
  if (!block || !['REST_PAUSE', 'CLUSTER', 'MYO_REPS'].includes(block.type)) return null;
  return block.miniRestSeconds != null && block.miniRestSeconds > 0 ? block.miniRestSeconds : null;
}

/** Material icon of an exercise by its muscle group (the dark tile of the card). */
export function exerciseIcon(muscle: string | null | undefined): string {
  switch ((muscle ?? '').trim().toLowerCase()) {
    case 'espalda': return 'rowing';
    case 'cardio': return 'directions_run';
    case 'abdomen': return 'self_improvement';
    case 'cuádriceps':
    case 'femoral':
    case 'glúteo':
    case 'aductores':
    case 'gemelo': return 'directions_walk';
    default: return 'fitness_center';
  }
}
