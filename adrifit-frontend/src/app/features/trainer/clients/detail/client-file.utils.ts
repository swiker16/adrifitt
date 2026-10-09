// Calculations of the client's file (mockup 06) that don't need Angular: header facts, the photo to compare
// with, the measurements table. Pure functions so they can be tested on their own.
import { WeeklyReport } from '../../../../shared/models/report.model';
import { PhotoPose, ProgressPhoto, samePose } from '../../../../shared/models/photo.model';
import { grouped, isoDay } from '../../dashboard/today-inbox';

const DAY = 86_400_000;

function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Calendar day (yyyy-MM-dd, local time) of a date or an instant. */
export function dayOf(iso: string): string {
  return iso.length === 10 ? iso : isoDay(new Date(iso));
}

function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);
}

/** Years old on `today`; null without a birth date. */
export function ageOn(birthDate: string | null | undefined, today: Date): number | null {
  if (!birthDate) return null;
  const b = parseDay(birthDate);
  let age = today.getFullYear() - b.getFullYear();
  if (today.getMonth() < b.getMonth() || (today.getMonth() === b.getMonth() && today.getDate() < b.getDate())) age--;
  return age >= 0 && age < 130 ? age : null;
}

/** "16 de julio" (or "16 de julio de 2025" when it isn't this year). */
export function longDay(iso: string, today: Date): string {
  const d = parseDay(dayOf(iso));
  const opts: Intl.DateTimeFormatOptions = d.getFullYear() === today.getFullYear()
    ? { day: 'numeric', month: 'long' }
    : { day: 'numeric', month: 'long', year: 'numeric' };
  return d.toLocaleDateString('es-ES', opts);
}

/** "16 jul" (or "16 jul 2025" when it isn't this year). */
export function shortDay(iso: string, today: Date): string {
  const d = parseDay(dayOf(iso));
  const opts: Intl.DateTimeFormatOptions = d.getFullYear() === today.getFullYear()
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' };
  return d.toLocaleDateString('es-ES', opts).replace(/\./g, '');
}

/** 66,8 / 85 / 1.950 (Spanish decimals, one at most unless asked). */
export function num(n: number, decimals = 1): string {
  const rounded = Math.round(n * 10 ** decimals) / 10 ** decimals;
  return grouped(rounded, Number.isInteger(rounded) ? 0 : decimals);
}

/** "+1,2", "−1,6", "0" (with the real minus sign). */
export function signed(n: number, decimals = 1): string {
  const rounded = Math.round(n * 10 ** decimals) / 10 ** decimals;
  if (rounded === 0) return '0';
  return (rounded > 0 ? '+' : '−') + num(Math.abs(rounded), decimals);
}

export interface Adherence {
  /** 0-100. */
  pct: number;
  /** Periods with at least one check-in… */
  done: number;
  /** …of the periods already due (the current one only once it has a check-in). */
  total: number;
  /** "semanas" for weekly check-ins, "revisiones" otherwise. */
  unit: string;
}

/**
 * Share of check-in periods with at least one check-in since the client started (mockup 06: "92 % ·
 * 11 de 12 semanas"). Periods of `frequencyDays` from `start`; the current period counts only when its
 * check-in has already been sent (it is not late yet). Null when no period is due yet.
 */
export function adherence(reportDays: string[], start: string, frequencyDays: number, today: Date): Adherence | null {
  const f = Math.max(1, Math.round(frequencyDays || 7));
  const elapsed = daysBetween(start, isoDay(today));
  if (elapsed < 0) return null;
  const periods = Math.floor(elapsed / f) + 1;
  const withReport = new Set<number>();
  for (const d of reportDays) {
    const k = Math.floor(daysBetween(start, d) / f);
    if (k >= 0 && k < periods) withReport.add(k);
  }
  const total = withReport.has(periods - 1) ? periods : periods - 1;
  if (total <= 0) return null;
  const done = withReport.size;
  return { pct: Math.round((done * 100) / total), done, total, unit: f === 7 ? 'semanas' : 'revisiones' };
}

/** "Domingo 11", "Hoy", "Mañana" (next 6 days) or "Dom 25 oct" further away. */
export function reviewDayLabel(iso: string, today: Date): string {
  const days = daysBetween(isoDay(today), iso);
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  const d = parseDay(iso);
  if (days > 1 && days < 7) {
    const w = d.toLocaleDateString('es-ES', { weekday: 'long' });
    return `${w.charAt(0).toUpperCase()}${w.slice(1)} ${d.getDate()}`;
  }
  const s = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Check-ins oldest first. */
export function ascending(reports: WeeklyReport[]): WeeklyReport[] {
  return [...reports].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
}

const POSE_ORDER: Record<PhotoPose, number> = { FRONT: 0, SIDE_RIGHT: 1, SIDE_LEFT: 2, SIDE: 1, BACK: 3, OTHER: 4 };

/** Photos of a check-in: front, right and left profile, back and the rest, each kind in the order they were sent. */
export function orderedPhotos(photos: ProgressPhoto[]): ProgressPhoto[] {
  return photos.map((p, i) => ({ p, i })).sort((a, b) => POSE_ORDER[a.p.pose] - POSE_ORDER[b.p.pose] || a.i - b.i).map((x) => x.p);
}

function photoTime(p: ProgressPhoto): string {
  return `${p.takenOn}|${p.uploadedAt ?? ''}|${String(p.id).padStart(12, '0')}`;
}

/**
 * Photo to compare `current` with ("foto inicial"): the client's first photo with the same pose (gallery,
 * questionnaire or an earlier check-in), or the photo in the same place of the first check-in with photos.
 */
export function initialPhotoFor(
  current: ProgressPhoto,
  index: number,
  allPhotos: ProgressPhoto[],
  reportsAsc: WeeklyReport[],
  currentReportId: number,
): ProgressPhoto | null {
  const others = allPhotos.filter((p) => p.reportId !== currentReportId && p.id !== current.id);
  if (current.pose !== 'OTHER') {
    const same = others.filter((p) => samePose(p.pose, current.pose)).sort((a, b) => photoTime(a).localeCompare(photoTime(b)));
    if (same.length) return same[0];
  }
  const first = reportsAsc.find((r) => r.id !== currentReportId && r.photos?.length);
  if (!first) return null;
  const photos = orderedPhotos(first.photos);
  return photos[Math.min(index, photos.length - 1)] ?? null;
}

export interface MeasureRow {
  key: string;
  label: string;
  value: number;
  unit: string;
  /** Against the first check-in that has it; null when this is the first one. */
  delta: number | null;
  /** Going down is good (waist, body fat) or up (strength). */
  lowerIsBetter: boolean;
  /** Check-in the change is measured against. */
  fromId: number | null;
}

/**
 * Body measurements of a check-in against the first check-in that has each one (circumferences of the
 * plan, and the old waist / body fat fields of older check-ins).
 */
export function measureRows(report: WeeklyReport, reportsAsc: WeeklyReport[]): MeasureRow[] {
  const rows: MeasureRow[] = [];
  const firstValue = (pick: (r: WeeklyReport) => number | null | undefined): { value: number; id: number } | null => {
    for (const r of reportsAsc) {
      const v = pick(r);
      if (v != null) return { value: v, id: r.id };
    }
    return null;
  };
  const row = (key: string, label: string, value: number, unit: string, first: { value: number; id: number } | null): MeasureRow => {
    const against = first && first.id !== report.id ? first : null;
    return {
      key, label, value, unit, lowerIsBetter: true,
      delta: against ? Math.round((value - against.value) * 10) / 10 : null,
      fromId: against?.id ?? null,
    };
  };
  for (const m of report.measurements ?? []) {
    rows.push(row(m.key, m.label.replace(/\s*\(circunferencia\)/i, ''), m.value, 'cm',
      firstValue((r) => r.measurements?.find((x) => x.key === m.key)?.value)));
  }
  if (report.waist != null && !rows.some((r) => /cintura/i.test(r.label))) {
    rows.push(row('waist', 'Cintura', report.waist, 'cm', firstValue((r) => r.waist)));
  }
  if (report.bodyFat != null) {
    rows.push(row('bodyFat', 'Grasa corporal', report.bodyFat, '%', firstValue((r) => r.bodyFat)));
  }
  return rows;
}
