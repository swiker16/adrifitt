// Rows of the trainer's client list (mockup 20): status light with its reason, plan, 4-week activity,
// next review and adherence. Pure functions (no Angular) so they can be tested on their own.
import { Client, ClientOverview } from '../../../shared/models/client.model';
import { BILLING_PERIOD_SUFFIX } from '../../../shared/models/plan.model';
import { isoDay, riskReason } from '../dashboard/today-inbox';
import { reviewDayLabel, shortDay } from './detail/client-file.utils';

const DAY = 86_400_000;

export type StatusKey = 'risk' | 'payment' | 'norutine' | 'inactive' | 'ok' | 'paused' | 'none' | 'unknown';
export type StatusTone = 'danger' | 'warning' | 'success' | 'violet' | 'info' | 'muted';

export interface RowStatus {
  key: StatusKey;
  label: string;
  tone: StatusTone;
  /** Line under the pill ("12 días sin entrenar", "Venció el 3 oct"…). */
  reason: string;
  /** The pill carries the traffic-light dot (risk, payment, up to date). */
  dot: boolean;
}

export type FilterKey = 'todos' | 'al-dia' | 'riesgo' | 'pago' | 'sin-rutina';
export type SortKey = 'riesgo' | 'recientes' | 'az';

export const FILTERS: { key: FilterKey; label: string; dot: StatusTone | null }[] = [
  { key: 'todos', label: 'Todos', dot: null },
  { key: 'al-dia', label: 'Al día', dot: 'success' },
  { key: 'riesgo', label: 'En riesgo', dot: 'danger' },
  { key: 'pago', label: 'Pago pendiente', dot: 'warning' },
  { key: 'sin-rutina', label: 'Sin rutina', dot: null },
];

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'recientes', label: 'Recientes' },
  { key: 'az', label: 'A–Z' },
  { key: 'riesgo', label: 'Riesgo' },
];

export interface ClientRow {
  client: Client;
  /** Null while the overview hasn't loaded (or failed). */
  o: ClientOverview | null;
  name: string;
  status: RowStatus;
}

function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Whole days from `iso` (a day or an instant, local time) to today. */
export function daysAgo(iso: string, today: Date): number {
  const day = iso.length === 10 ? parseDay(iso) : parseDay(isoDay(new Date(iso)));
  return Math.round((parseDay(isoDay(today)).getTime() - day.getTime()) / DAY);
}

/** "hoy", "ayer", "hace 3 días" (up to 13), "el 3 oct" further back. */
function agoText(iso: string, today: Date): string {
  const n = daysAgo(iso, today);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'ayer';
  if (n < 14) return `hace ${n} días`;
  return `el ${shortDay(iso, today)}`;
}

/** "el dom" for the last 6 days, "el 3 oct" before. */
function sinceText(iso: string, today: Date): string {
  const n = daysAgo(iso, today);
  if (n <= 0) return 'hoy';
  if (n === 1) return 'ayer';
  if (n < 7) return 'el ' + parseDay(iso).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
  return `el ${shortDay(iso, today)}`;
}

/** "Entrenó hoy", "Entrenó hace 3 días", "Sin entrenos registrados". */
export function trainedText(o: ClientOverview, today: Date): string {
  return o.lastTrainedOn ? `Entrenó ${agoText(o.lastTrainedOn, today)}` : 'Sin entrenos registrados';
}

/**
 * Status light: the same criteria as the client's file (06) and the "Hoy" panel (05), plus the two special
 * states of the list: "Sin activar cuenta" and "Sin rutina desde…".
 */
export function rowStatus(c: Client, o: ClientOverview | null, today: Date): RowStatus {
  if (!o) return { key: 'unknown', label: '—', tone: 'muted', reason: '', dot: false };
  if (!o.accountActivated) {
    return { key: 'inactive', label: 'Sin activar cuenta', tone: 'info', reason: `Alta ${agoText(c.createdAt, today)}`, dot: false };
  }
  if (!o.subscriptionStatus) return { key: 'none', label: 'Sin plan', tone: 'muted', reason: 'Sin suscripción activa', dot: false };
  if (o.subscriptionStatus === 'PAUSED') return { key: 'paused', label: 'Pausado', tone: 'muted', reason: 'Suscripción pausada', dot: false };
  if (o.risk?.level === 'HIGH') return { key: 'risk', label: 'En riesgo', tone: 'danger', reason: riskReason(o.risk), dot: true };
  if (o.overdueSince) {
    return { key: 'payment', label: 'Pago pendiente', tone: 'warning', reason: `Venció ${sinceText(o.overdueSince, today)}`, dot: true };
  }
  if (o.risk) return { key: 'risk', label: 'En riesgo', tone: 'warning', reason: riskReason(o.risk), dot: true };
  if (o.withoutRoutine) {
    const label = o.withoutRoutineSince ? `Sin rutina desde ${sinceText(o.withoutRoutineSince, today)}` : 'Sin rutina';
    return { key: 'norutine', label, tone: 'violet', reason: trainedText(o, today), dot: false };
  }
  return { key: 'ok', label: 'Al día', tone: 'success', reason: trainedText(o, today), dot: true };
}

export function matchesFilter(r: ClientRow, f: FilterKey): boolean {
  switch (f) {
    case 'todos': return true;
    case 'al-dia': return r.status.key === 'ok';
    case 'riesgo': return r.status.key === 'risk';
    case 'pago': return !!r.o?.overdueSince;
    case 'sin-rutina': return !!r.o && r.o.subscriptionStatus === 'ACTIVE' && r.o.withoutRoutine;
  }
}

const RANK: Record<StatusKey, number> = { risk: 0, payment: 1, norutine: 3, inactive: 4, ok: 5, paused: 6, none: 7, unknown: 8 };

function rank(r: ClientRow): number {
  // Amber risk after the payments, red before.
  if (r.status.key === 'risk') return r.o?.risk?.level === 'HIGH' ? 0 : 2;
  return RANK[r.status.key];
}

/** Most urgent first: red, payments (oldest first), amber, no routine, not activated, the rest. */
export function byRisk(a: ClientRow, b: ClientRow): number {
  const d = rank(a) - rank(b);
  if (d) return d;
  if (a.status.key === 'risk' && b.status.key === 'risk') {
    const da = a.o?.risk?.daysWithoutTraining ?? -1;
    const db = b.o?.risk?.daysWithoutTraining ?? -1;
    if (da !== db) return db - da;
    const ma = a.o?.risk?.missedCheckIns ?? 0;
    const mb = b.o?.risk?.missedCheckIns ?? 0;
    if (ma !== mb) return mb - ma;
  }
  if (a.status.key === 'payment' && b.status.key === 'payment') {
    const c = (a.o?.overdueSince ?? '').localeCompare(b.o?.overdueSince ?? '');
    if (c) return c;
  }
  if (a.status.key === 'ok' && b.status.key === 'ok') {
    const c = (a.o?.adherencePct ?? 101) - (b.o?.adherencePct ?? 101);
    if (c) return c;
  }
  return a.name.localeCompare(b.name, 'es');
}

export function sortRows(rows: ClientRow[], sort: SortKey): ClientRow[] {
  const list = [...rows];
  if (sort === 'az') return list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (sort === 'recientes') return list.sort((a, b) => b.client.createdAt.localeCompare(a.client.createdAt) || b.client.id - a.client.id);
  return list.sort(byRisk);
}

/** "Ganar músculo · desde mar" (or "· nuevo" in its first week). */
export function subtitle(c: Client, today: Date): string {
  const since = daysAgo(c.createdAt, today) < 7
    ? 'nuevo'
    : 'desde ' + new Date(c.createdAt).toLocaleDateString('es-ES',
        new Date(c.createdAt).getFullYear() === today.getFullYear() ? { month: 'short' } : { month: 'short', year: 'numeric' })
        .replace('.', '');
  return c.objective?.trim() ? `${c.objective.trim()} · ${since}` : since.charAt(0).toUpperCase() + since.slice(1);
}

/** "85 €/mes", "230 €/trimestre". */
export function priceText(o: ClientOverview): string {
  if (o.price == null || !o.billingPeriod) return '';
  const n = Math.round(o.price * 100) / 100;
  const s = Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
  return `${s} €${BILLING_PERIOD_SUFFIX[o.billingPeriod]}`;
}

/** Bar heights (%) of the last 4 weeks over the days of its routine (as in "Hoy"). */
export function spark(o: ClientOverview): number[] {
  const max = Math.max(o.routineDaysPerWeek ?? 0, ...o.weeklyTraining, 1);
  return o.weeklyTraining.map((v) => Math.max(8, Math.round((v * 100) / max)));
}

export function sparkLabel(o: ClientOverview): string {
  const w = o.weeklyTraining;
  const per = o.routineDaysPerWeek ? ` de ${o.routineDaysPerWeek}` : '';
  return `Días entrenados por semana, de la más antigua a esta: ${w.join(', ')}${per}`;
}

export interface ReviewCell {
  value: string;
  sub: string | null;
  overdue: boolean;
}

/** "Hace 4 días · Vencida", "Domingo 11", "Primera: 15 oct" or null (no active plan). */
export function reviewCell(o: ClientOverview, today: Date): ReviewCell | null {
  if (!o.nextReviewDate || !o.reviewFrequencyDays) return null;
  if (o.pendingReportAt) {
    // Sent and waiting for feedback: the next one counts from the day it was sent (as in the file, 06).
    const next = parseDay(isoDay(new Date(o.pendingReportAt)));
    next.setDate(next.getDate() + o.reviewFrequencyDays);
    return { value: reviewDayLabel(isoDay(next), today), sub: null, overdue: false };
  }
  if (o.reviewState === 'OVERDUE') {
    const n = daysAgo(o.nextReviewDate, today);
    return { value: n === 1 ? 'Ayer' : `Hace ${n} días`, sub: 'Vencida', overdue: true };
  }
  const label = reviewDayLabel(o.nextReviewDate, today);
  return o.reportCount === 0 ? { value: `Primera: ${shortDay(o.nextReviewDate, today)}`, sub: null, overdue: false }
    : { value: label, sub: null, overdue: false };
}

export function adherenceTitle(o: ClientOverview): string {
  if (o.adherencePct == null) return 'Aún no le ha tocado ningún seguimiento';
  const unit = o.reviewFrequencyDays === 7 || o.reviewFrequencyDays == null ? 'semanas' : 'revisiones';
  return `${o.adherenceDone} de ${o.adherenceTotal} ${unit} con seguimiento`;
}

export function searchText(c: Client): string {
  return normalize([c.firstName, c.lastName, c.email, c.phone, c.objective, `${c.firstName} ${c.lastName}`].filter(Boolean).join(' '));
}

export function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}
