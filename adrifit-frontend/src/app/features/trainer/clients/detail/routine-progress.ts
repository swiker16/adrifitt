import { ExerciseBlock, Workout, WorkoutExercise } from '../../../../shared/models/workout.model';
import { SetValue, WorkoutLog } from '../../../../shared/models/workout-log.model';
import { blockDetails, blockSummary, isWorkBlock } from '../../../../shared/utils/blocks';
import { exerciseKey } from '../../../../shared/utils/exercise-key';

/** One time the client did an exercise of the routine: its sets in order and the top weight. */
export interface ExerciseSession {
  logId: number;
  date: string;
  sets: SetValue[];
  topKg: number;
  /** Top weight minus the one of the session before (null for the first one). */
  deltaKg: number | null;
}

/** An exercise of a routine day, with what was prescribed and every session logged (newest first). */
export interface RoutineExercise {
  key: string;
  name: string;
  /** What the trainer prescribed: "4 × 8 · RIR 2 · 2 min". */
  prescription: string;
  /** Fewest reps prescribed for each set when it is a plain number or range ("8", "8-10"); else null. */
  minReps: number | null;
  sessions: ExerciseSession[];
  /** Most sets in a session (columns of the table). */
  maxSets: number;
  /** Change of the top weight from the first session to the last one (null with fewer than two). */
  totalDeltaKg: number | null;
  firstDate: string | null;
}

/** A day of the routine and how the client has done it. */
export interface RoutineDay {
  dayNumber: number;
  dayName: string;
  /** Sessions of this day logged with this routine. */
  sessions: number;
  lastOn: string | null;
  exercises: RoutineExercise[];
}

const round = (n: number) => Math.round(n * 100) / 100;

/** "4 × 8 · RIR 2 · 2 min" for a plain block; the block's label first for the rest. */
export function prescription(ex: WorkoutExercise): string {
  const blocks = (ex.blocks ?? []).filter(isWorkBlock);
  if (blocks.length) return blocks.map((b) => (b.type === 'NORMAL' ? blockDetails(b) : blockSummary(b))).join(' / ');
  const parts = [ex.sets && ex.reps ? `${ex.sets} × ${ex.approxReps || ex.reps}` : ex.sets ? `${ex.sets} series` : null, ex.rir != null ? `RIR ${ex.rir}` : null];
  return parts.filter(Boolean).join(' · ');
}

/** Fewest reps of each set when every work block is a plain one with "8" or "8-10" reps. */
export function minReps(blocks: ExerciseBlock[] | null | undefined, fallback: number | null): number | null {
  const work = (blocks ?? []).filter(isWorkBlock);
  if (!work.length) return fallback;
  if (work.some((b) => b.type !== 'NORMAL')) return null;
  const mins = work.map((b) => /^\s*(\d+)\s*(?:[-–]\s*\d+\s*)?$/.exec(b.reps ?? '')).map((m) => (m ? +m[1] : null));
  if (mins.some((m) => m === null)) return null;
  return Math.min(...(mins as number[]));
}

/**
 * The client's logs of a routine laid out like the routine: day → exercise → sessions. An exercise is
 * matched by its id, or by its name for logs whose exercise was changed in the routine since.
 */
export function routineProgress(workout: Workout, logs: WorkoutLog[]): RoutineDay[] {
  const mine = logs
    .filter((l) => l.workoutId === workout.id)
    .sort((a, b) => b.performedOn.localeCompare(a.performedOn) || b.id - a.id);
  const days = new Map<number, RoutineDay>();
  const ordered = [...workout.exercises].sort((a, b) => (a.dayNumber ?? 1) - (b.dayNumber ?? 1) || a.orderIndex - b.orderIndex);
  for (const ex of ordered) {
    const n = ex.dayNumber ?? 1;
    if (!days.has(n)) {
      const dayLogs = mine.filter((l) => l.dayNumber === n);
      days.set(n, { dayNumber: n, dayName: ex.dayName?.trim() || `Día ${n}`, sessions: dayLogs.length, lastOn: dayLogs[0]?.performedOn ?? null, exercises: [] });
    }
    const key = exerciseKey(ex.exerciseName);
    const sessions: ExerciseSession[] = [];
    for (const log of mine) {
      if (log.dayNumber !== n) continue;
      const done = log.exercises.find((e) => e.exerciseId != null && e.exerciseId === ex.id)
        ?? log.exercises.find((e) => exerciseKey(e.exerciseName) === key);
      if (!done?.sets.length) continue;
      const sets = [...done.sets].sort((a, b) => a.setNumber - b.setNumber);
      sessions.push({ logId: log.id, date: log.performedOn, sets, topKg: Math.max(...sets.map((s) => s.weightKg)), deltaKg: null });
    }
    for (let i = 0; i < sessions.length - 1; i++) sessions[i].deltaKg = round(sessions[i].topKg - sessions[i + 1].topKg);
    const first = sessions[sessions.length - 1];
    days.get(n)!.exercises.push({
      key: `${n}-${ex.id ?? key}`,
      name: ex.exerciseName,
      prescription: prescription(ex),
      minReps: minReps(ex.blocks, ex.reps ?? null),
      sessions,
      maxSets: Math.max(0, ...sessions.map((s) => s.sets.length)),
      totalDeltaKg: sessions.length > 1 ? round(sessions[0].topKg - first.topKg) : null,
      firstDate: first?.date ?? null,
    });
  }
  return [...days.values()];
}
