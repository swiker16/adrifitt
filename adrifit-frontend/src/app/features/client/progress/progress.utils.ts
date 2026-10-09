import { ExerciseProgressPoint } from '../../../shared/models/workout-log.model';
import { WeeklyReport } from '../../../shared/models/report.model';
import { dayKey, toDate, weekStart } from '../../../shared/utils/weeks';

export { streakWeeks, toDate, weekStart } from '../../../shared/utils/weeks';

/** Period of "Mi progreso": 1, 3 or 6 months, counted in whole weeks (this one included). */
export type Period = '1M' | '3M' | '6M';
export const PERIODS: Period[] = ['1M', '3M', '6M'];
export const PERIOD_WEEKS: Record<Period, number> = { '1M': 4, '3M': 12, '6M': 26 };

/** Monday of the first of the last `weeks` weeks (the current one is the last). */
export function periodStart(weeks: number, now: Date): Date {
  const s = weekStart(now);
  s.setDate(s.getDate() - (weeks - 1) * 7);
  return s;
}

/** Strength of a session: the estimated 1RM when reps were logged, otherwise the top weight. */
export const strengthOf = (p: ExerciseProgressPoint): number => p.estimatedOneRepMaxKg ?? p.maxWeightKg;

/** The best strength of each of the `weeks` weeks from `start` (null in weeks without the exercise). */
export function weeklyBest(points: ExerciseProgressPoint[], start: Date, weeks: number): { start: Date; value: number | null }[] {
  const out = Array.from({ length: weeks }, (_, i) => ({
    start: new Date(start.getFullYear(), start.getMonth(), start.getDate() + i * 7),
    value: null as number | null,
  }));
  const index = new Map(out.map((w, i) => [dayKey(w.start), i]));
  for (const p of points) {
    const i = index.get(dayKey(weekStart(toDate(p.date))));
    if (i === undefined) continue;
    const v = strengthOf(p);
    out[i].value = out[i].value === null ? v : Math.max(out[i].value as number, v);
  }
  return out;
}

/** Waist of a check-in: the "cintura" measurement of plans with measurements, or the old waist field. */
export function waistOf(r: WeeklyReport): number | null {
  const m = r.measurements?.find((x) => x.key === 'cintura');
  return m?.value ?? r.waist ?? null;
}

/** First and last value and their difference; null with fewer than two values. */
export function change(values: number[]): { first: number; last: number; diff: number } | null {
  if (values.length < 2) return null;
  const first = values[0];
  const last = values[values.length - 1];
  return { first, last, diff: Math.round((last - first) * 10) / 10 };
}
