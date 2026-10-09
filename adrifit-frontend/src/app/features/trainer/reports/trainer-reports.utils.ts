import { WeeklyReport } from '../../../shared/models/report.model';
import { ReviewScheduleItem } from '../../../shared/models/task.model';

/** Calculations of the "Seguimientos" page (mockup 22), without Angular. */

export type FilterType = 'pending' | 'reviewed' | 'all';
export type SortType = 'oldest' | 'newest';

/** Pending: the ones waiting longest first. Reviewed / all: the latest first. */
export function defaultSort(filter: FilterType): SortType {
  return filter === 'pending' ? 'oldest' : 'newest';
}

function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Every word typed is in the name, without accents ("maria lop" → "María López"). */
export function matchesName(name: string, query: string): boolean {
  const q = fold(query);
  if (!q) return true;
  const n = fold(name);
  return q.split(/\s+/).every((w) => n.includes(w));
}

/**
 * Reviews in a row without a check-in: 1 when the review date passed less than one period ago, 2 when
 * the next one has passed too… (0 when it isn't overdue).
 */
export function missedReviews(s: Pick<ReviewScheduleItem, 'daysUntil' | 'frequencyDays'>): number {
  if (s.daysUntil >= 0) return 0;
  const freq = Math.max(1, s.frequencyDays);
  return Math.floor((-s.daysUntil - 1) / freq) + 1;
}

/**
 * The pending check-in after `id` in `list` (wrapping round to the start), never `id` itself; null when
 * there is no other one.
 */
export function queueAfter(list: WeeklyReport[], id: number): WeeklyReport | null {
  const i = list.findIndex((r) => r.id === id);
  const ordered = i < 0 ? list : [...list.slice(i + 1), ...list.slice(0, i)];
  return ordered.find((r) => r.id !== id && r.status === 'PENDING') ?? null;
}

/** "hace 20 min", "hace 5 h", "ayer", "hace 3 días", "8 oct". */
export function sentAgo(iso: string, now: Date): string {
  const d = new Date(iso);
  const mins = Math.max(0, Math.round((now.getTime() - d.getTime()) / 60000));
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days <= 0) {
    if (mins < 1) return 'ahora';
    if (mins < 60) return `hace ${mins} min`;
    return `hace ${Math.floor(mins / 60)} h`;
  }
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
    .replace(/\./g, '');
}

/** "Jueves 8 oct, 07:46" (or "Lunes 5 oct" for a date without time). */
export function sentOn(iso: string, withTime = true): string {
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  const weekday = d.toLocaleDateString('es-ES', { weekday: 'long' });
  const day = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace(/\./g, '');
  const text = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day}`;
  if (!withTime || iso.length === 10) return text;
  return `${text}, ${d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`;
}
