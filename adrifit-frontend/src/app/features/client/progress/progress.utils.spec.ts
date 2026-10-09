import { WeeklyReport } from '../../../shared/models/report.model';
import { change, periodStart, streakWeeks, waistOf, weekStart, weeklyBest } from './progress.utils';

// Friday 9 October 2026
const NOW = new Date(2026, 9, 9, 18, 30);

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Some day of the week `back` weeks before this one. */
const weeksAgo = (back: number, weekday = 2) => {
  const d = weekStart(NOW);
  d.setDate(d.getDate() - back * 7 + weekday);
  return iso(d);
};

describe('Mi progreso · helpers', () => {
  it('starts a period on the Monday of its first week', () => {
    expect(iso(weekStart(NOW))).toBe('2026-10-05');
    expect(iso(periodStart(4, NOW))).toBe('2026-09-14');
    expect(iso(periodStart(12, NOW))).toBe('2026-07-20');
  });

  it('counts the weeks in a row with a session', () => {
    expect(streakWeeks([], NOW)).toEqual({ current: 0, best: 0 });
    // This week and the 8 before: 9 weeks, a record.
    const nine = Array.from({ length: 9 }, (_, i) => weeksAgo(i));
    expect(streakWeeks(nine, NOW)).toEqual({ current: 9, best: 9 });
    // Two sessions in one week count once.
    expect(streakWeeks([weeksAgo(0, 0), weeksAgo(0, 3), weeksAgo(1)], NOW)).toEqual({ current: 2, best: 2 });
  });

  it('keeps the streak while this week has no session yet', () => {
    expect(streakWeeks([weeksAgo(1), weeksAgo(2), weeksAgo(3)], NOW).current).toBe(3);
    // Nothing last week either: broken.
    expect(streakWeeks([weeksAgo(2), weeksAgo(3)], NOW).current).toBe(0);
  });

  it('remembers the best streak', () => {
    const old = [weeksAgo(10), weeksAgo(11), weeksAgo(12), weeksAgo(13)];
    expect(streakWeeks([...old, weeksAgo(0), weeksAgo(1)], NOW)).toEqual({ current: 2, best: 4 });
  });

  it('crosses the change to winter time', () => {
    // 25 October 2026 is the last Sunday of October: Mondays 19 and 26 are 7 days apart.
    const after = new Date(2026, 10, 4);
    expect(streakWeeks(['2026-10-20', '2026-10-27', '2026-11-03'], after)).toEqual({ current: 3, best: 3 });
  });

  it('takes the best session of each week (estimated 1RM, or the weight without reps)', () => {
    const start = periodStart(4, NOW);
    const p = (date: string, max: number, rm: number | null) =>
      ({ date, maxWeightKg: max, volumeKg: 0, estimatedOneRepMaxKg: rm, bestRir: null });
    const weeks = weeklyBest(
      [p(weeksAgo(5), 50, 60), p(weeksAgo(3, 0), 60, 70), p(weeksAgo(3, 4), 62, 72.5), p(weeksAgo(1), 65, null)],
      start,
      4,
    );
    expect(weeks.map((w) => iso(w.start))).toEqual(['2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05']);
    expect(weeks.map((w) => w.value)).toEqual([72.5, null, 65, null]);
  });

  it('reads the waist from the measurements or the old field', () => {
    const r = (extra: Partial<WeeklyReport>) => ({ id: 1, clientId: 1, weight: 70, status: 'PENDING', createdAt: '', photos: [], ...extra }) as WeeklyReport;
    expect(waistOf(r({ measurements: [{ key: 'pecho', label: 'Pecho', value: 90 }, { key: 'cintura', label: 'Cintura', value: 71 }] }))).toBe(71);
    expect(waistOf(r({ waist: 74.5 }))).toBe(74.5);
    expect(waistOf(r({}))).toBeNull();
  });

  it('gives the change between the first and the last value', () => {
    expect(change([68.4, 67.9, 66.8])).toEqual({ first: 68.4, last: 66.8, diff: -1.6 });
    expect(change([66.8])).toBeNull();
  });
});
