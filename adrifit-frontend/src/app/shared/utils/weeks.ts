/** Weeks (Monday to Sunday, local time) of plain dates: shared by Mi progreso and the loads panel. */

const DAY = 86_400_000;

/** A plain 'YYYY-MM-DD' as that local day; a date-time as the local moment it was. */
export function toDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
}

/** Monday 00:00 (local) of the week of `d`. */
export function weekStart(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

export const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * Weeks in a row with at least one session. The current streak counts back from this week or, while this
 * week has none yet, from the previous one (it is not broken until the week ends). `best` is the longest ever.
 */
export function streakWeeks(dates: string[], now: Date): { current: number; best: number } {
  const weeks = new Set(dates.map((d) => dayKey(weekStart(toDate(d)))));
  if (weeks.size === 0) return { current: 0, best: 0 };

  const back = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
  let cursor = weekStart(now);
  if (!weeks.has(dayKey(cursor))) cursor = back(cursor);
  let current = 0;
  while (weeks.has(dayKey(cursor))) {
    current++;
    cursor = back(cursor);
  }

  const starts = [...new Set(dates.map((d) => weekStart(toDate(d)).getTime()))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < starts.length; i++) {
    // Mondays a week apart (23-25 h of DST change aside).
    run = i > 0 && Math.round((starts[i] - starts[i - 1]) / DAY) === 7 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current) };
}
