/** "Mi semana": which day of the routine / diet the client does on each weekday. */
export interface PlanDay {
  dayNumber: number;
  name: string;
}

export interface WeekDayEntry {
  /** 1 = Monday … 7 = Sunday. */
  weekday: number;
  /** null = rest (routine) or not set. */
  dayNumber: number | null;
}

export interface WeekSection {
  planId: number;
  planName: string;
  days: PlanDay[];
  week: WeekDayEntry[];
  /** The client organised the week; otherwise the days rotate. */
  configured: boolean;
}

export interface WeekPlan {
  workout: WeekSection | null;
  diet: WeekSection | null;
}

export type WeekKind = 'rutina' | 'dieta';

export const WEEKDAYS: { n: number; short: string; long: string }[] = [
  { n: 1, short: 'L', long: 'Lunes' },
  { n: 2, short: 'M', long: 'Martes' },
  { n: 3, short: 'X', long: 'Miércoles' },
  { n: 4, short: 'J', long: 'Jueves' },
  { n: 5, short: 'V', long: 'Viernes' },
  { n: 6, short: 'S', long: 'Sábado' },
  { n: 7, short: 'D', long: 'Domingo' },
];

/** Weekday (1 = Monday) of a date. */
export function weekdayOf(date: Date = new Date()): number {
  const d = date.getDay();
  return d === 0 ? 7 : d;
}

/**
 * Day of the plan for a weekday by the client's week: a number, 'REST', or null when the week isn't set
 * (then the days rotate as always).
 */
export function dayForWeekday(section: WeekSection | null | undefined, weekday: number): number | 'REST' | null {
  if (!section?.configured) return null;
  const entry = section.week.find((e) => e.weekday === weekday);
  return entry?.dayNumber ?? 'REST';
}

// ── Reminders ────────────────────────────────────────────────────────────────

export type ReminderKind = 'MEAL' | 'SUPPLEMENT' | 'OTHER';

export interface Reminder {
  id: number;
  kind: ReminderKind;
  title: string;
  /** "HH:mm". */
  time: string;
  weekdays: number[];
  mealName: string | null;
  supplementId: number | null;
  enabled: boolean;
}

export interface ReminderRequest {
  kind: ReminderKind;
  title: string;
  time: string;
  weekdays: number[];
  mealName?: string | null;
  supplementId?: number | null;
  enabled?: boolean;
}

/** "L M X J V", "Todos los días", "Fines de semana". */
export function weekdaysLabel(days: number[]): string {
  const set = [...new Set(days)].sort();
  if (set.length === 7) return 'Todos los días';
  if (set.join() === '1,2,3,4,5') return 'De lunes a viernes';
  if (set.join() === '6,7') return 'Fines de semana';
  return set.map((n) => WEEKDAYS[n - 1]?.short ?? '').join(' ');
}

// ── Supplements ──────────────────────────────────────────────────────────────

export interface Supplement {
  id: number;
  name: string;
  dose: string | null;
  timing: string | null;
  notes: string | null;
  /** "HH:mm": the hour its reminder starts with. */
  suggestedTime: string | null;
  updatedAt: string;
}

/** The trainer's description of the supplementation as a whole (notes null = none). */
export interface SupplementNotes {
  notes: string | null;
  updatedAt: string | null;
}

export interface SupplementRequest {
  name: string;
  dose?: string | null;
  timing?: string | null;
  notes?: string | null;
  suggestedTime?: string | null;
}
