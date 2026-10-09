// Panel "Hoy" (screen 05): everything waiting for the trainer in one list, ordered by urgency, each item
// with the action that resolves it. Built from GET /api/dashboard/trainer; also used by the menu counter.
import { PAYMENT_METHOD_LABEL } from '../../../shared/models/payment.model';
import { AgendaItem, AtRiskClient, TrainerDashboard } from '../../../shared/models/dashboard.model';

export type InboxKind = 'checkin' | 'checkin-late' | 'payment' | 'message' | 'video' | 'routine-end' | 'no-routine' | 'lead';
/** Filter chips of the list. Routines and requests only show under "Todo". */
export type InboxGroup = 'checkins' | 'payments' | 'messages' | 'other';
export type Tone = 'brand' | 'danger' | 'info' | 'violet' | 'success' | 'warning';

export interface InboxLink {
  label: string;
  link: (string | number)[];
  query?: Record<string, string | number>;
}

export interface InboxItem {
  key: string;
  kind: InboxKind;
  group: InboxGroup;
  icon: string;
  tone: Tone;
  clientId: number | null;
  name: string;
  initials: string;
  tag: string;
  detail: string;
  /** Relative age ("hace 2 h", "ayer", "en 3 días") and its exact date for the title. */
  age: string;
  ageTitle: string;
  action: InboxLink & { primary: boolean };
  /** Other ways to resolve it (menu ⋯). */
  more: InboxLink[];
  /** Hours waited / hours it should wait at most: above 1 it is late. */
  urgency: number;
  /** Rough time it takes to resolve (for "Te llevará unos N minutos"). */
  minutes: number;
}

const KIND_ORDER: InboxKind[] = ['checkin', 'payment', 'message', 'video', 'routine-end', 'no-routine', 'lead', 'checkin-late'];
/**
 * "Más urgente primero": first what only the trainer can resolve (check-ins to review, overdue payments,
 * chats, videos), then routines and website requests, and last the check-ins a client hasn't sent (a
 * reminder). Inside each tier, the one that has waited longest compared with what it should wait.
 */
const TIER: Record<InboxKind, number> = {
  checkin: 0, payment: 0, message: 0, video: 0, 'routine-end': 1, 'no-routine': 1, lead: 1, 'checkin-late': 2,
};
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Everything pending, the most urgent first. Lists come limited from the server (20 each). */
export function buildInbox(d: TrainerDashboard, now: Date = new Date()): InboxItem[] {
  const items: InboxItem[] = [];
  const t = now.getTime();
  const withReport = new Set((d.reportsWithoutFeedback ?? []).map((r) => r.clientId));

  for (const r of d.reportsWithoutFeedback ?? []) {
    const parts: string[] = [];
    if (r.photoCount) parts.push(`${r.photoCount} ${r.photoCount === 1 ? 'foto' : 'fotos'}`);
    if (r.weight != null) {
      parts.push(`${decimal(r.weight)} kg` + (r.weightChange != null ? ` (${signed(r.weightChange)})` : ''));
    }
    if (r.comments?.trim()) parts.push(`“${r.comments.trim()}”`);
    items.push({
      key: `checkin-${r.reportId}`, kind: 'checkin', group: 'checkins', icon: 'photo_camera', tone: 'brand',
      clientId: r.clientId, name: fullName(r.clientFirstName, r.clientLastName), initials: initials(r.clientFirstName, r.clientLastName),
      tag: r.checkInNumber > 1 ? `Seguimiento nº ${r.checkInNumber}` : 'Primer seguimiento',
      detail: parts.join(' · ') || 'Seguimiento enviado',
      ...ageOf(r.reportDate, now),
      action: { label: 'Revisar', link: ['/trainer/clients', r.clientId], query: { tab: 'progreso' }, primary: true },
      more: [{ label: 'Ir a seguimientos', link: ['/trainer/reports'] }],
      urgency: (t - time(r.reportDate)) / (24 * HOUR), minutes: 5,
    });
  }

  // Review due and the client didn't send its check-in (the ones that did are above).
  const today = isoDay(now);
  for (const r of d.pendingReviews ?? []) {
    if (r.nextReviewDate > today || withReport.has(r.clientId)) continue;
    const late = daysBetween(r.nextReviewDate, today);
    items.push({
      key: `late-${r.clientId}`, kind: 'checkin-late', group: 'checkins', icon: 'event_busy', tone: 'warning',
      clientId: r.clientId, name: fullName(r.clientFirstName, r.clientLastName), initials: initials(r.clientFirstName, r.clientLastName),
      tag: late === 0 ? 'Seguimiento para hoy' : 'Seguimiento sin enviar',
      detail: [late === 0 ? 'Le toca hoy' : `Le tocaba el ${shortDate(r.nextReviewDate)}`, r.planName].filter(Boolean).join(' · '),
      age: late === 0 ? 'hoy' : relativeDays(late), ageTitle: longDate(r.nextReviewDate),
      action: r.messagingEnabled
        ? { label: 'Recordar', link: ['/trainer/messages'], query: { clientId: r.clientId }, primary: false }
        : { label: 'Ver ficha', link: ['/trainer/clients', r.clientId], primary: false },
      more: [{ label: 'Abrir la ficha', link: ['/trainer/clients', r.clientId] }],
      urgency: (late * DAY) / (72 * HOUR), minutes: 1,
    });
  }

  for (const p of d.overduePayments ?? []) {
    const notified = !!p.transferNotifiedAt;
    const method = notified ? 'transferencia avisada' : p.method ? PAYMENT_METHOD_LABEL[p.method].toLowerCase() : null;
    items.push({
      key: `pay-${p.paymentId}`, kind: 'payment', group: 'payments', icon: notified ? 'account_balance' : 'credit_card_off',
      tone: notified ? 'info' : 'danger',
      clientId: p.clientId, name: fullName(p.clientFirstName, p.clientLastName), initials: initials(p.clientFirstName, p.clientLastName),
      tag: notified ? 'Transferencia por confirmar' : 'Cobro vencido',
      detail: [p.concept, euros(p.amount), `venció el ${shortDate(p.dueDate)}`, method].filter(Boolean).join(' · '),
      age: relativeDays(p.daysOverdue), ageTitle: `Vencido el ${longDate(p.dueDate)}`,
      action: notified
        ? { label: 'Confirmar', link: ['/trainer/payments'], query: { clientId: p.clientId }, primary: false }
        : p.messagingEnabled
          ? { label: 'Recordar', link: ['/trainer/messages'], query: { clientId: p.clientId }, primary: false }
          : { label: 'Ver cobro', link: ['/trainer/payments'], query: { clientId: p.clientId }, primary: false },
      more: [
        { label: 'Ver sus cobros', link: ['/trainer/payments'], query: { clientId: p.clientId } },
        { label: 'Abrir la ficha', link: ['/trainer/clients', p.clientId], query: { tab: 'pagos' } },
      ],
      urgency: (p.daysOverdue * DAY) / (72 * HOUR), minutes: 2,
    });
  }

  for (const c of d.unreadConversations ?? []) {
    items.push({
      key: `msg-${c.clientId}`, kind: 'message', group: 'messages', icon: 'chat_bubble', tone: 'info',
      clientId: c.clientId, name: fullName(c.clientFirstName, c.clientLastName), initials: initials(c.clientFirstName, c.clientLastName),
      tag: c.unreadCount === 1 ? 'Mensaje sin leer' : `${c.unreadCount} mensajes sin leer`,
      detail: c.lastMessage ? `“${c.lastMessage}”` : 'Mensaje nuevo',
      ...ageOf(c.firstUnreadAt, now),
      action: { label: 'Responder', link: ['/trainer/messages'], query: { clientId: c.clientId }, primary: false },
      more: [{ label: 'Abrir la ficha', link: ['/trainer/clients', c.clientId] }],
      urgency: (t - time(c.firstUnreadAt)) / (12 * HOUR), minutes: 3,
    });
  }

  for (const v of d.videosToReview ?? []) {
    items.push({
      key: `video-${v.videoId}`, kind: 'video', group: 'messages', icon: 'videocam', tone: 'info',
      clientId: v.clientId, name: fullName(v.clientFirstName, v.clientLastName), initials: initials(v.clientFirstName, v.clientLastName),
      tag: 'Vídeo de técnica',
      detail: [v.exerciseName, v.note ? `“${v.note}”` : null].filter(Boolean).join(' · '),
      ...ageOf(v.uploadedAt, now),
      action: { label: 'Responder', link: ['/trainer/biblioteca/videos'], query: { clientId: v.clientId }, primary: false },
      more: [{ label: 'Abrir la ficha', link: ['/trainer/clients', v.clientId] }],
      urgency: (t - time(v.uploadedAt)) / (48 * HOUR), minutes: 4,
    });
  }

  for (const w of d.endingWorkouts ?? []) {
    const left = daysBetween(today, w.endsOn);
    items.push({
      key: `end-${w.clientId}`, kind: 'routine-end', group: 'other', icon: 'event_repeat', tone: 'violet',
      clientId: w.clientId, name: fullName(w.clientFirstName, w.clientLastName), initials: initials(w.clientFirstName, w.clientLastName),
      tag: left < 0 ? 'Rutina terminada' : left === 0 ? 'Rutina termina hoy' : left === 1 ? 'Rutina termina mañana'
        : `Rutina termina el ${weekdayName(w.endsOn)}`,
      detail: `${w.workoutName} · ${w.weeksCompleted} de ${w.durationWeeks} semanas completadas`,
      age: left < 0 ? relativeDays(-left) : left === 0 ? 'hoy' : left === 1 ? 'mañana' : `en ${left} días`,
      ageTitle: `Último día: ${longDate(w.endsOn)}`,
      action: { label: 'Asignar nueva', link: ['/trainer/clients', w.clientId], query: { tab: 'plan', asignar: 'rutina' }, primary: false },
      more: [{ label: 'Ver la rutina', link: ['/trainer/workouts', w.workoutId] }],
      urgency: (7 - left) / 7, minutes: 8,
    });
  }

  for (const c of d.clientsWithoutWorkouts ?? []) {
    items.push({
      key: `noroutine-${c.clientId}`, kind: 'no-routine', group: 'other', icon: 'fitness_center', tone: 'violet',
      clientId: c.clientId, name: fullName(c.clientFirstName, c.clientLastName), initials: initials(c.clientFirstName, c.clientLastName),
      tag: 'Sin rutina activa',
      detail: [c.planName, c.lastWorkoutName ? `la última fue «${c.lastWorkoutName}»` : 'aún no ha tenido ninguna'].filter(Boolean).join(' · '),
      age: '', ageTitle: '',
      action: { label: 'Asignar rutina', link: ['/trainer/clients', c.clientId], query: { tab: 'plan', asignar: 'rutina' }, primary: false },
      more: [{ label: 'Ir a la biblioteca', link: ['/trainer/biblioteca/rutinas'] }],
      urgency: 0.5, minutes: 8,
    });
  }

  for (const l of d.leadsToReview ?? []) {
    const answered = l.status === 'QUESTIONNAIRE_COMPLETED';
    items.push({
      key: `lead-${l.leadId}`, kind: 'lead', group: 'other', icon: 'person_add', tone: 'success',
      clientId: null, name: fullName(l.firstName, l.lastName), initials: initials(l.firstName, l.lastName),
      tag: answered ? 'Cuestionario respondido' : 'Nueva solicitud',
      detail: [answered ? 'Cuestionario completo' : null, l.objective, l.planName ? `interesado en el plan ${l.planName}` : null]
        .filter(Boolean).join(' · '),
      ...ageOf(l.receivedAt, now),
      action: { label: 'Ver solicitud', link: ['/trainer/leads'], query: { id: l.leadId }, primary: false },
      more: [],
      urgency: (t - time(l.receivedAt)) / (48 * HOUR), minutes: 4,
    });
  }

  return items.sort((a, b) =>
    TIER[a.kind] - TIER[b.kind] || b.urgency - a.urgency || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)
    || a.name.localeCompare(b.name, 'es'));
}

/** How many items there are in all, also beyond the 20 of each list (menu counter, "Tienes N cosas pendientes"). */
export function inboxCounts(d: TrainerDashboard, now: Date = new Date()): Record<'all' | Exclude<InboxGroup, 'other'>, number> {
  const today = isoDay(now);
  const withReport = new Set((d.reportsWithoutFeedback ?? []).map((r) => r.clientId));
  const late = (d.pendingReviews ?? []).filter((r) => r.nextReviewDate <= today && !withReport.has(r.clientId)).length;
  const checkins = Math.max(d.reportsPendingFeedback ?? 0, (d.reportsWithoutFeedback ?? []).length) + late;
  const payments = Math.max(d.overduePaymentsCount ?? 0, (d.overduePayments ?? []).length);
  const messages = (d.unreadConversations ?? []).length + Math.max(d.pendingVideos ?? 0, (d.videosToReview ?? []).length);
  const other = Math.max(d.endingWorkoutsCount ?? 0, (d.endingWorkouts ?? []).length)
    + Math.max(d.clientsWithoutWorkout ?? 0, (d.clientsWithoutWorkouts ?? []).length)
    + Math.max(d.pendingLeads ?? 0, (d.leadsToReview ?? []).length);
  return { all: checkins + payments + messages + other, checkins, payments, messages };
}

// ── This week ──

export interface WeekCell {
  date: string;
  letter: string;
  /** Day of the month (month calendar). */
  day?: number;
  state: 'past' | 'today' | 'future';
  items: AgendaItem[];
  reviews: number;
  payments: number;
  /** Still to do that day (reviews and payments due). */
  dueReviews: number;
  duePayments: number;
}

const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

export function weekCells(agenda: AgendaItem[], now: Date = new Date()): WeekCell[] {
  const today = isoDay(now);
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  return LETTERS.map((letter, i) => {
    const date = isoDay(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i));
    const items = agenda.filter((a) => a.date === date);
    return {
      date, letter, items,
      state: date < today ? 'past' : date === today ? 'today' : 'future',
      reviews: items.filter((a) => a.type === 'REVIEW' || a.type === 'REVIEW_DONE').length,
      payments: items.filter((a) => a.type === 'PAYMENT' || a.type === 'PAYMENT_DONE').length,
      dueReviews: items.filter((a) => a.type === 'REVIEW').length,
      duePayments: items.filter((a) => a.type === 'PAYMENT').length,
    } satisfies WeekCell;
  });
}

/**
 * The current month as calendar rows (Monday first): null for the blank cells before day 1 and after
 * the last day, so the grid always has whole weeks.
 */
export function monthCells(agenda: AgendaItem[], now: Date = new Date()): (WeekCell | null)[] {
  const today = isoDay(now);
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (WeekCell | null)[] = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) {
    const at = new Date(now.getFullYear(), now.getMonth(), d);
    const date = isoDay(at);
    const items = agenda.filter((a) => a.date === date);
    cells.push({
      date, day: d, letter: LETTERS[(at.getDay() + 6) % 7], items,
      state: date < today ? 'past' : date === today ? 'today' : 'future',
      reviews: items.filter((a) => a.type === 'REVIEW' || a.type === 'REVIEW_DONE').length,
      payments: items.filter((a) => a.type === 'PAYMENT' || a.type === 'PAYMENT_DONE').length,
      dueReviews: items.filter((a) => a.type === 'REVIEW').length,
      duePayments: items.filter((a) => a.type === 'PAYMENT').length,
    });
  }
  while (cells.length % 7) cells.push(null);
  return cells;
}

/** "El domingo se concentran 6 revisiones." (the day with most still to do from today on, from 2 items). */
export function busiestDay(cells: WeekCell[]): string | null {
  let best: WeekCell | null = null;
  const due = (c: WeekCell) => c.dueReviews + c.duePayments;
  for (const c of cells) {
    if (c.state === 'past') continue;
    if (!best || due(c) > due(best)) best = c;
  }
  if (!best || due(best) < 2) return null;
  const parts = [
    best.dueReviews ? `${best.dueReviews} ${best.dueReviews === 1 ? 'revisión' : 'revisiones'}` : '',
    best.duePayments ? `${best.duePayments} ${best.duePayments === 1 ? 'cobro' : 'cobros'}` : '',
  ].filter(Boolean).join(' y ');
  return best.state === 'today' ? `Hoy se concentran ${parts}.` : `El ${weekdayName(best.date)} se concentran ${parts}.`;
}

/** Why a client is at risk: "Sin entrenar 12 días · 2 seguimientos sin enviar · cobro vencido". */
export function riskReason(c: AtRiskClient): string {
  const parts: string[] = [];
  if (c.daysWithoutTraining != null && c.daysWithoutTraining >= 10) {
    parts.push(c.lastTrainedOn ? `Sin entrenar ${c.daysWithoutTraining} días` : `Sin registrar entrenos (${c.daysWithoutTraining} días)`);
  } else if (c.trainedDays != null && c.windowDays && c.routineDaysPerWeek
    && c.trainedDays * 14 < c.routineDaysPerWeek * c.windowDays) {
    const perWeek = Math.round((c.trainedDays * 7) / c.windowDays);
    parts.push(`Entrena ${perWeek} de ${c.routineDaysPerWeek} días`);
  }
  if (c.missedCheckIns >= 2) parts.push(`${c.missedCheckIns} seguimientos sin enviar`);
  else if (c.missedCheckIns === 1) parts.push('sin seguimiento');
  if (c.overduePayment) parts.push('cobro vencido');
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ── Formatting (Spanish) ──

export function fullName(first: string | null | undefined, last: string | null | undefined): string {
  return `${first ?? ''} ${last ?? ''}`.trim() || 'Sin nombre';
}

export function initials(first: string | null | undefined, last: string | null | undefined): string {
  return ((first?.trim()[0] ?? '') + (last?.trim()[0] ?? '')).toUpperCase() || '?';
}

/** Avatar colour of a person, always the same one. */
export function avatarTone(id: number | null, name: string): Tone {
  const tones: Tone[] = ['brand', 'info', 'violet', 'success', 'warning', 'danger'];
  const seed = id ?? [...name].reduce((s, ch) => s + ch.charCodeAt(0), 0);
  return tones[Math.abs(seed) % tones.length];
}

/** 2.040 € / 85,50 € (Spanish CLDR leaves 4-digit numbers ungrouped; the app groups them). */
export function euros(n: number | null | undefined, decimals?: number): string {
  const v = n ?? 0;
  const d = decimals ?? (Number.isInteger(v) ? 0 : 2);
  return `${grouped(v, d)} €`;
}

export function grouped(n: number, decimals = 0): string {
  const [int, frac] = Math.abs(n).toFixed(decimals).split('.');
  const withDots = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (n < 0 ? '−' : '') + withDots + (frac ? `,${frac}` : '');
}

function decimal(n: number): string {
  return grouped(n, Number.isInteger(n) ? 0 : 1);
}

function signed(n: number): string {
  return n === 0 ? '0' : (n > 0 ? '+' : '−') + grouped(Math.abs(n), Number.isInteger(n) ? 0 : 1);
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Calendar days from a to b (yyyy-MM-dd). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);
}

export function shortDate(iso: string): string {
  return parseDay(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
}

export function longDate(iso: string): string {
  return parseDay(iso).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
}

export function weekdayName(iso: string): string {
  return parseDay(iso).toLocaleDateString('es-ES', { weekday: 'long' });
}

function time(iso: string): number {
  return new Date(iso).getTime();
}

function relativeDays(days: number): string {
  return days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days} días`;
}

/** "ahora", "hace 25 min", "hace 2 h", "ayer", "hace 5 días" and the exact date for the title. */
function ageOf(iso: string, now: Date): { age: string; ageTitle: string } {
  const at = new Date(iso);
  const minutes = Math.max(0, Math.floor((now.getTime() - at.getTime()) / 60000));
  const title = at.toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  if (minutes < 1) return { age: 'ahora', ageTitle: title };
  if (minutes < 60) return { age: `hace ${minutes} min`, ageTitle: title };
  if (minutes < 24 * 60 && isoDay(at) === isoDay(now)) return { age: `hace ${Math.floor(minutes / 60)} h`, ageTitle: title };
  return { age: relativeDays(daysBetween(isoDay(at), isoDay(now))), ageTitle: title };
}
