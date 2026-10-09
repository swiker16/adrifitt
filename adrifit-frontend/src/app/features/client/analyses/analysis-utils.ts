import { ClientAnalysis } from '../../../shared/models/analysis.model';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** Same limit as the server (PDF, or all the photos together). */
export const MAX_ANALYSIS_BYTES = 15 * 1024 * 1024;
/** Most photos (sheets) of one blood test, as on the server. */
export const MAX_ANALYSIS_PHOTOS = 10;

/** A Date from "2026-10-02" (local day, not UTC) or from an instant. */
function toDay(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "2 oct", or "3 mar 2025" in another year. */
export function shortDay(iso: string, now: Date = new Date()): string {
  const d = toDay(iso);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "hoy", "ayer" or {@link shortDay}. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const days = Math.round((startOfDay(now) - startOfDay(toDay(iso))) / 86_400_000);
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  return shortDay(iso, now);
}

/** "1,2 MB", "860 KB", "512 B" (Spanish decimal comma). */
export function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${(mb < 10 ? mb.toFixed(1) : String(Math.round(mb))).replace('.', ',')} MB`;
}

/** Second line of a row: "Analítica del 2 oct · 1,2 MB" or "Analítica del 4 jul · 3 fotos". */
export function rowMeta(a: ClientAnalysis, now: Date = new Date()): string {
  const what = a.photoCount ? (a.photoCount === 1 ? '1 foto' : `${a.photoCount} fotos`) : sizeLabel(a.fileSize);
  return `Analítica del ${shortDay(a.analysisDate, now)} · ${what}`;
}

/**
 * The reviewed blood test shown open (actions and the trainer's comment): the last one reviewed.
 * Older reviewed ones stay on a single line until they are tapped.
 */
export function latestReviewedId(list: ClientAnalysis[]): number | null {
  let best: ClientAnalysis | null = null;
  for (const a of list) {
    if (a.status !== 'REVIEWED') continue;
    const at = a.reviewedAt ?? a.uploadedAt;
    if (!best || at > (best.reviewedAt ?? best.uploadedAt)) best = a;
  }
  return best?.id ?? null;
}

/** A copy of the list with the item at `index` moved one place (-1 before, +1 after). */
export function moveItem<T>(list: readonly T[], index: number, dir: -1 | 1): T[] {
  const to = index + dir;
  const copy = [...list];
  if (index < 0 || index >= copy.length || to < 0 || to >= copy.length) return copy;
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

/** "1 documento" / "4 documentos". */
export function documentsLabel(n: number): string {
  return n === 1 ? '1 documento' : `${n} documentos`;
}
