import { ReviewScheduleItem, TaskPriority, TaskType, TrainerTask } from '../../../shared/models/task.model';
import { Tone, avatarTone, isoDay } from '../dashboard/today-inbox';

// ── Dates (yyyy-MM-dd, local) ──

const DAY = 86_400_000;

export function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(iso: string, days: number): string {
  const d = parseDay(iso);
  d.setDate(d.getDate() + days);
  return isoDay(d);
}

export function diffDays(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / DAY);
}

/** Monday of the week of the day. */
export function mondayOf(iso: string): string {
  const d = parseDay(iso);
  return addDays(iso, -((d.getDay() + 6) % 7));
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
const WEEKDAYS_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const WEEKDAYS_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

function weekdayIndex(iso: string): number {
  return (parseDay(iso).getDay() + 6) % 7;
}

/** "3 oct" (with the year when it is not this one). */
export function dayMonth(iso: string, today?: string): string {
  const d = parseDay(iso);
  const year = today && parseDay(today).getFullYear() !== d.getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${year}`;
}

/** "5 – 11 octubre", "28 septiembre – 4 octubre", "29 diciembre 2025 – 4 enero 2026". */
export function weekRangeLabel(monday: string): string {
  const a = parseDay(monday);
  const b = parseDay(addDays(monday, 6));
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${b.getFullYear()}`;
  }
  if (a.getMonth() !== b.getMonth()) {
    return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
  }
  return `${a.getDate()} – ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}

/** Due date of a task in its row: "Hoy", "Mañana", "Sáb 10 oct", "3 oct · vencida", "Sin fecha". */
export function dueLabel(task: Pick<TrainerTask, 'dueDate' | 'status'>, today: string): string {
  if (!task.dueDate) return 'Sin fecha';
  const days = diffDays(today, task.dueDate);
  if (days < 0 && task.status !== 'DONE') return `${dayMonth(task.dueDate, today)} · vencida`;
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  return `${WEEKDAYS_SHORT[weekdayIndex(task.dueDate)]} ${dayMonth(task.dueDate, today)}`;
}

/** "Recalculado hoy 06:00" / "ayer 06:00" / "el 5 oct, 06:00" for the last daily run. */
export function lastRunLabel(at: string, now: Date = new Date()): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  const days = diffDays(isoDay(when), isoDay(now));
  if (days <= 0) return `Recalculado hoy ${time}`;
  if (days === 1) return `Recalculado ayer ${time}`;
  return `Recalculado el ${dayMonth(isoDay(when), isoDay(now))}, ${time}`;
}

// ── Review calendar ──

export type CalKind = 'pending' | 'overdue' | 'scheduled' | 'done';

export interface CalEntry {
  key: string;
  clientId: number;
  name: string;
  /** "Sara R." */
  short: string;
  initials: string;
  tone: Tone;
  kind: CalKind;
  /** Overdue column: days since the review date. */
  daysLate: number;
  /** Router link and query params of the chip. */
  link: (string | number)[];
  query: Record<string, number> | null;
  /** Full description for screen readers and the tooltip. */
  label: string;
}

export interface CalDay {
  date: string;
  /** "Lun" */
  weekday: string;
  day: number;
  today: boolean;
  entries: CalEntry[];
}

export interface ReviewWeek {
  overdue: CalEntry[];
  /** Some of the overdue ones have no check-in sent (the note under the column). */
  overdueWithoutReport: boolean;
  days: CalDay[];
}

function shortName(full: string): string {
  const [first, ...rest] = full.trim().split(/\s+/);
  const last = rest.join(' ');
  return last ? `${first} ${last[0].toUpperCase()}.` : first || 'Sin nombre';
}

function nameInitials(full: string): string {
  const [first, ...rest] = full.trim().split(/\s+/);
  return ((first?.[0] ?? '') + (rest[0]?.[0] ?? '')).toUpperCase() || '?';
}

/**
 * Overdue column: the reviews whose date has passed without a check-in, plus the ones with a check-in
 * waiting for feedback whose date was before this week (the rest of those stay on their day).
 */
function inOverdueColumn(item: ReviewScheduleItem, thisMonday: string): boolean {
  if (item.daysUntil >= 0) return false;
  return !item.pendingReportId || item.nextReviewDate < thisMonday;
}

function entry(item: ReviewScheduleItem, kind: CalKind, date: string, today: string): CalEntry {
  const base = {
    clientId: item.clientId,
    name: item.clientName,
    short: shortName(item.clientName),
    initials: nameInitials(item.clientName),
    tone: avatarTone(item.clientId, item.clientName),
  };
  const pendingQuery = item.pendingReportId ? { id: item.pendingReportId } : null;
  switch (kind) {
    case 'pending':
      return {
        ...base, key: `p${item.clientId}-${date}`, kind, daysLate: Math.max(0, -item.daysUntil),
        link: ['/trainer/reports'], query: pendingQuery,
        label: `${item.clientName}: seguimiento recibido${item.pendingReportAt ? ' el ' + dayMonth(isoDay(new Date(item.pendingReportAt)), today) : ''}, falta tu feedback`,
      };
    case 'overdue': {
      const late = Math.max(1, -item.daysUntil);
      return {
        ...base, key: `o${item.clientId}`, kind: item.pendingReportId ? 'pending' : 'overdue', daysLate: late,
        link: ['/trainer/reports'], query: pendingQuery,
        label: item.pendingReportId
          ? `${item.clientName}: revisión vencida hace ${late} ${late === 1 ? 'día' : 'días'}, seguimiento recibido sin feedback`
          : `${item.clientName}: revisión vencida hace ${late} ${late === 1 ? 'día' : 'días'}, sin seguimiento enviado`,
      };
    }
    case 'done':
      return {
        ...base, key: `d${item.clientId}-${date}`, kind, daysLate: 0, link: ['/trainer/clients', item.clientId], query: null,
        label: `${item.clientName}: revisada el ${WEEKDAYS_LONG[weekdayIndex(date)]} ${dayMonth(date, today)}`,
      };
    default:
      return {
        ...base, key: `s${item.clientId}-${date}`, kind, daysLate: 0, link: ['/trainer/clients', item.clientId], query: null,
        label: `${item.clientName}: revisión el ${WEEKDAYS_LONG[weekdayIndex(date)]} ${dayMonth(date, today)} (${item.planName}, cada ${item.frequencyDays} días)`,
      };
  }
}

const KIND_ORDER: Record<CalKind, number> = { pending: 0, overdue: 1, scheduled: 2, done: 3 };

/**
 * One week of the review calendar from the schedule (asked once and spread here, never per week):
 * the review date of every client (repeated every `frequencyDays` in later weeks), the ones reviewed
 * that week on their `lastReviewDate` and the overdue column, which is always "as of today".
 */
export function reviewWeek(schedule: ReviewScheduleItem[], monday: string, today: string): ReviewWeek {
  const thisMonday = mondayOf(today);
  const sunday = addDays(monday, 6);
  const days: CalDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, weekday: WEEKDAYS_SHORT[i], day: parseDay(date).getDate(), today: date === today, entries: [] };
  });
  const put = (date: string, e: CalEntry) => {
    if (date < monday || date > sunday) return;
    days[diffDays(monday, date)].entries.push(e);
  };
  const overdue: CalEntry[] = [];
  for (const item of schedule) {
    if (item.lastReviewDate) put(item.lastReviewDate, entry(item, 'done', item.lastReviewDate, today));
    if (inOverdueColumn(item, thisMonday)) {
      overdue.push(entry(item, 'overdue', item.nextReviewDate, today));
      continue;
    }
    if (item.pendingReportId) {
      put(item.nextReviewDate, entry(item, 'pending', item.nextReviewDate, today));
      continue;
    }
    // Scheduled: the next date and, for later weeks, the following ones of the same frequency.
    const freq = Math.max(1, item.frequencyDays);
    let date = item.nextReviewDate;
    if (date < monday) date = addDays(date, Math.ceil(diffDays(date, monday) / freq) * freq);
    for (; date <= sunday; date = addDays(date, freq)) put(date, entry(item, 'scheduled', date, today));
  }
  for (const d of days) {
    d.entries.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'es'));
  }
  overdue.sort((a, b) => b.daysLate - a.daysLate || a.name.localeCompare(b.name, 'es'));
  return { overdue, overdueWithoutReport: overdue.some((e) => e.kind === 'overdue'), days };
}

/** Reviews of the current week (overdue ones of this week and the ones already done included). */
export function reviewsThisWeek(schedule: ReviewScheduleItem[], today: string): number {
  const monday = mondayOf(today);
  const week = reviewWeek(schedule, monday, today);
  const overdueThisWeek = schedule.filter((s) => inOverdueColumn(s, monday) && s.nextReviewDate >= monday).length;
  return week.days.reduce((n, d) => n + d.entries.length, 0) + overdueThisWeek;
}

// ── Quick add ("Llamar a @Pablo mañana") ──

export interface QuickClient {
  id: number;
  firstName: string;
  lastName: string;
}

export interface QuickToken {
  kind: 'client' | 'type' | 'date' | 'priority';
  label: string;
  /** False: "@x" with no client or with more than one. */
  ok: boolean;
}

export interface QuickTask {
  title: string;
  clientId: number | null;
  type: TaskType;
  priority: TaskPriority;
  dueDate: string | null;
  tokens: QuickToken[];
}

/** Lower case without accents, one char per char (so the positions still match the text). */
function foldChars(text: string): string {
  return Array.from(text, (c) => {
    const f = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return f.length === 1 ? f : c;
  }).join('');
}

function fold(text: string): string {
  return foldChars(text).trim();
}

const TYPE_WORDS: { type: TaskType; re: RegExp }[] = [
  { type: 'CALL', re: /\b(llam(ar|ad[ao]s?|o|a|e|arle|arla)|telefone\w*)\b/ },
  { type: 'PAYMENT', re: /\b(cobr(ar|o|os|arle|arla)|pagos?|cuotas?|facturas?)\b/ },
  { type: 'REVIEW', re: /\b(revis(ar|ion|iones|arle|arla))\b/ },
];
const TYPE_TAGS: Record<string, TaskType> = {
  llamada: 'CALL', llamar: 'CALL', cobro: 'PAYMENT', cobrar: 'PAYMENT', pago: 'PAYMENT', revision: 'REVIEW',
  tarea: 'TASK', otro: 'OTHER',
};
const WEEKDAY_WORDS = ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo'];
const MONTH_WORDS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

interface Span { start: number; end: number; replace: string }

function matchClient(text: string, folded: string, clients: QuickClient[]): { span: Span; token: QuickToken; clientId: number | null } | null {
  const at = /(^|\s)@([\p{L}\p{N}][\p{L}\p{N}'-]*)(\s+[\p{L}\p{N}][\p{L}\p{N}'-]*)?/u.exec(folded);
  if (!at) return null;
  const start = at.index + at[1].length;
  const w1 = at[2];
  const w2 = at[3]?.trim();
  const full = (c: QuickClient) => fold(`${c.firstName} ${c.lastName}`);
  if (w2) {
    const both = clients.filter((c) => full(c).startsWith(`${w1} ${w2}`));
    if (both.length === 1) {
      const end = start + 1 + w1.length + at[3]!.length;
      const c = both[0];
      return { span: { start, end, replace: `${c.firstName} ${c.lastName}` }, token: { kind: 'client', label: `@${c.firstName} ${c.lastName}`, ok: true }, clientId: c.id };
    }
  }
  const end = start + 1 + w1.length;
  const one = clients.filter((c) => full(c).startsWith(w1) || fold(c.lastName).startsWith(w1)
    || fold(c.firstName).split(/\s+/).some((p) => p.startsWith(w1)));
  if (one.length === 1) {
    // The name stays in the title as the client writes it ("Llamar a @pablo" → "Llamar a Pablo").
    const c = one[0];
    const name = fold(c.firstName).startsWith(w1) || !fold(c.lastName).startsWith(w1) ? c.firstName.split(/\s+/)[0] : c.lastName;
    return { span: { start, end, replace: name }, token: { kind: 'client', label: `@${c.firstName} ${c.lastName}`, ok: true }, clientId: c.id };
  }
  return {
    span: { start, end, replace: text.slice(start + 1, end) },
    token: { kind: 'client', label: one.length ? `@${text.slice(start + 1, end)}: ¿cuál de ${one.length}?` : `@${text.slice(start + 1, end)}: sin cliente`, ok: false },
    clientId: null,
  };
}

function matchDate(folded: string, today: string): { span: Span; token: QuickToken; date: string } | null {
  const lead = String.raw`(?:^|\s)((?:para\s+)?(?:(?:el|este|esta)\s+)?(?:(?:proximo|que viene)\s+)?)`;
  const rules: { re: RegExp; date: (m: RegExpExecArray) => string | null; label: (m: RegExpExecArray, d: string) => string }[] = [
    { re: new RegExp(lead + String.raw`(pasado manana)(?=$|[\s,.;!?])`), date: () => addDays(today, 2), label: () => 'pasado mañana' },
    { re: new RegExp(lead + String.raw`(hoy)(?=$|[\s,.;!?])`), date: () => today, label: () => 'hoy' },
    { re: new RegExp(String.raw`(?:^|\s)((?:para\s+)?)(?<!la\s)(manana)(?=$|[\s,.;!?])`), date: () => addDays(today, 1), label: () => 'mañana' },
    {
      re: new RegExp(lead + `(${WEEKDAY_WORDS.join('|')})(?=$|[\\s,.;!?])`),
      date: (m) => {
        const target = WEEKDAY_WORDS.indexOf(m[2]);
        const ahead = (target - weekdayIndex(today) + 7) % 7 || 7;
        return addDays(today, ahead);
      },
      label: (_m, d) => `${WEEKDAYS_LONG[weekdayIndex(d)]} ${dayMonth(d, today)}`,
    },
    {
      re: new RegExp(lead + String.raw`(\d{1,2})\s+de\s+(` + MONTH_WORDS.join('|') + String.raw`)(?=$|[\s,.;!?])`),
      date: (m) => futureDate(today, Number(m[2]), MONTH_WORDS.indexOf(m[3]) + 1, null),
      label: (_m, d) => dayMonth(d, today),
    },
    {
      re: new RegExp(lead + String.raw`(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?(?=$|[\s,.;!?])`),
      date: (m) => futureDate(today, Number(m[2]), Number(m[3]), m[4] ? Number(m[4].length === 2 ? '20' + m[4] : m[4]) : null),
      label: (_m, d) => dayMonth(d, today),
    },
    {
      re: new RegExp(String.raw`(?:^|\s)((?:para\s+)?)(?:en|dentro de)\s+(\d{1,3})\s+dias?(?=$|[\s,.;!?])`),
      date: (m) => addDays(today, Number(m[2])),
      label: (_m, d) => dayMonth(d, today),
    },
  ];
  for (const rule of rules) {
    const m = rule.re.exec(folded);
    if (!m) continue;
    const date = rule.date(m);
    if (!date) continue;
    const start = m.index + (m[0].length - m[0].trimStart().length);
    const end = m.index + m[0].length;
    return { span: { start, end, replace: '' }, token: { kind: 'date', label: rule.label(m, date), ok: true }, date };
  }
  return null;
}

function futureDate(today: string, day: number, month: number, year: number | null): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const t = parseDay(today);
  let y = year ?? t.getFullYear();
  const make = (yy: number) => new Date(yy, month - 1, day);
  let d = make(y);
  if (d.getMonth() !== month - 1) return null;
  if (year == null && isoDay(d) < today) {
    y += 1;
    d = make(y);
  }
  return isoDay(d);
}

/**
 * Reads the one-line quick add: "@cliente" (by first name, surname or both; the "@" goes, the name
 * stays in the title), the type from the words ("llamar", "cobrar", "revisar") or a "#llamada" tag,
 * simple dates ("hoy", "mañana", "pasado mañana", "el viernes", "12/10", "12 de octubre", "en 3 días";
 * removed from the title) and "!alta" / "!baja" / "urgente" for the priority.
 */
export function parseQuickTask(text: string, clients: QuickClient[], today: string): QuickTask {
  const folded = foldChars(text);
  const spans: Span[] = [];
  const tokens: QuickToken[] = [];
  let clientId: number | null = null;
  let type: TaskType = 'TASK';
  let priority: TaskPriority = 'MEDIUM';
  let dueDate: string | null = null;

  const client = matchClient(text, folded, clients);
  if (client) {
    spans.push(client.span);
    tokens.push(client.token);
    clientId = client.clientId;
  }

  const tag = /(^|\s)#([a-z]+)(?=$|[\s,.;!?])/.exec(folded);
  if (tag && TYPE_TAGS[tag[2]]) {
    type = TYPE_TAGS[tag[2]];
    spans.push({ start: tag.index + tag[1].length, end: tag.index + tag[0].length, replace: '' });
  } else {
    const found = TYPE_WORDS.find((w) => w.re.test(folded));
    if (found) type = found.type;
  }
  if (type !== 'TASK') tokens.push({ kind: 'type', label: TYPE_LABEL[type], ok: true });

  const date = matchDate(folded, today);
  if (date && !spans.some((s) => date.span.start < s.end && s.start < date.span.end)) {
    spans.push(date.span);
    tokens.push(date.token);
    dueDate = date.date;
  }

  const prio = /(^|\s)!(alta|media|baja)(?=$|[\s,.;!?])/.exec(folded);
  if (prio) {
    priority = prio[2] === 'alta' ? 'HIGH' : prio[2] === 'baja' ? 'LOW' : 'MEDIUM';
    spans.push({ start: prio.index + prio[1].length, end: prio.index + prio[0].length, replace: '' });
  } else if (/\burgente\b/.test(folded)) {
    priority = 'HIGH';
  }
  if (priority !== 'MEDIUM') tokens.push({ kind: 'priority', label: priority === 'HIGH' ? 'Alta' : 'Baja', ok: true });

  let title = text;
  for (const s of [...spans].sort((a, b) => b.start - a.start)) {
    title = title.slice(0, s.start) + s.replace + title.slice(s.end);
  }
  title = title.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '').trim();
  if (title) title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title, clientId, type, priority, dueDate, tokens };
}

const TYPE_LABEL: Record<TaskType, string> = {
  REVIEW: 'Revisión',
  TASK: 'Tarea',
  CALL: 'Llamada',
  PAYMENT: 'Cobro',
  OTHER: 'Otro',
};

/** Pending first, then by due date (no date last) and by id: the order of the list. */
export function byDueDate(a: TrainerTask, b: TrainerTask): number {
  if (a.status !== b.status) return a.status === 'PENDING' ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (!a.dueDate) return 1;
    if (!b.dueDate) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return a.id - b.id;
}
