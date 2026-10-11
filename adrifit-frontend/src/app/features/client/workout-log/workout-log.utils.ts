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
 * Rest after a row: its block's rest, else the exercise's; null when the trainer set none (the app doesn't
 * make one up: the card counts the time instead).
 */
export function restSecondsOf(block: ExerciseBlock | null, exerciseRest: number | null | undefined): number | null {
  return block?.restSeconds ?? exerciseRest ?? null;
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
