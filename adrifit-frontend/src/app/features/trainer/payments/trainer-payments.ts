import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  LOCALE_ID,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { formatNumber } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { PaymentService } from '../../../core/services/payment.service';
import { ClientService } from '../../../core/services/client.service';
import { TaskService } from '../../../core/services/task.service';
import { NotifyService } from '../../../core/services/notify.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { Client } from '../../../shared/models/client.model';
import {
  BankDetails,
  DailyJobLastRun,
  Payment,
  PaymentReminder,
  PaymentSummary,
} from '../../../shared/models/payment.model';
import { BILLING_PERIOD_LABEL } from '../../../shared/models/plan.model';
import { dailyJobErrors } from '../../../shared/models/task.model';
import { isoDate } from '../../../shared/utils/download';
import { BillingTabs } from './billing-tabs';
import { ConfirmService } from '../../../core/services/confirm.service';

/** Chips over the list. Overdue and "transfer announced" are pending charges filtered here. */
type Filter = 'ALL' | 'PENDING' | 'OVERDUE' | 'NOTIFIED' | 'PAID' | 'REFUNDED' | 'CANCELLED';
type Tone = 'brand' | 'warning' | 'danger' | 'info' | 'success' | 'violet' | 'neutral';
/** The one main action of a row, by state. */
type Primary = 'CONFIRM' | 'REMIND' | 'MARK_PAID' | 'REFUND' | null;

interface Note {
  icon: string | null;
  text: string;
  danger?: boolean;
}

interface HistoryItem {
  tone: Tone;
  text: string;
  /** ISO instant, or null when the moment isn't known (cancelled charges). */
  at: string | null;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const AVATAR_TONES: Tone[] = ['brand', 'info', 'success', 'violet', 'warning', 'danger'];
const DAY = 86_400_000;
/** From this width the panel fits next to the list (with the menu); below, it opens as a dialog. */
const WIDE = '(min-width: 1360px)';

@Component({
  selector: 'app-trainer-payments',
  imports: [MatIconModule, FormsModule, RouterLink, BillingTabs],
  templateUrl: './trainer-payments.html',
  styleUrl: './trainer-payments.scss',
})
export class TrainerPayments {
  private readonly paymentService = inject(PaymentService);
  private readonly confirmer = inject(ConfirmService);
  private readonly clientService = inject(ClientService);
  private readonly taskService = inject(TaskService);
  private readonly notify = inject(NotifyService);
  private readonly dashboard = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly paneEl = viewChild<ElementRef<HTMLElement>>('pane');

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly payments = signal<Payment[]>([]);
  readonly summary = signal<PaymentSummary | null>(null);
  readonly lastRun = signal<DailyJobLastRun | null>(null);
  readonly bank = signal<BankDetails | null>(null);
  readonly clients = signal<Client[]>([]);

  readonly filter = signal<Filter>('ALL');
  readonly clientFilter = signal<number | null>(null);
  readonly moreOpen = signal(false);
  /** Row whose ⋯ menu is open. */
  readonly menuFor = signal<number | null>(null);

  readonly busyId = signal<number | null>(null);
  readonly runningJobs = signal(false);
  readonly reminding = signal(false);

  /** Selected rows ("Recordar a los N"): only pending charges whose transfer wasn't announced. */
  readonly selection = signal<ReadonlySet<number>>(new Set());

  // Side panel (bottom sheet on phones)
  readonly openId = signal<number | null>(null);
  readonly payMethod = signal<'TRANSFER' | 'CASH'>('TRANSFER');
  readonly payNotes = signal('');
  readonly reminders = signal<PaymentReminder[] | null>(null);
  /** Wide desktop: the panel sits next to the list; below, it covers the page as a dialog. */
  readonly wide = signal(false);
  private returnFocus: HTMLElement | null = null;

  // New payment modal (as before)
  readonly showCreate = signal(false);
  readonly creating = signal(false);
  readonly createError = signal<string | null>(null);
  newClientId: number | null = null;
  newAmount: number | null = null;
  newConcept = '';
  newDueDate = isoDate();

  readonly sortedClients = computed(() =>
    [...this.clients()].sort((a, b) => this.fullName(a).localeCompare(this.fullName(b), 'es')),
  );

  readonly counts = computed(() => {
    const c: Record<Filter, number> = { ALL: 0, PENDING: 0, OVERDUE: 0, NOTIFIED: 0, PAID: 0, REFUNDED: 0, CANCELLED: 0 };
    for (const p of this.payments()) {
      c.ALL++;
      c[p.status]++;
      if (p.status === 'PENDING' && p.overdue) c.OVERDUE++;
      if (this.notified(p)) c.NOTIFIED++;
    }
    return c;
  });

  readonly mainChips: { value: Filter; label: string; tone?: 'danger' | 'info' }[] = [
    { value: 'ALL', label: 'Todos' },
    { value: 'PENDING', label: 'Por cobrar' },
    { value: 'OVERDUE', label: 'Vencidos', tone: 'danger' },
    { value: 'NOTIFIED', label: 'Transf. avisada', tone: 'info' },
    { value: 'PAID', label: 'Pagados' },
  ];
  readonly moreChips: { value: Filter; label: string }[] = [
    { value: 'REFUNDED', label: 'Devueltos' },
    { value: 'CANCELLED', label: 'Anulados' },
  ];
  readonly moreLabel = computed(() => this.moreChips.find((c) => c.value === this.filter())?.label ?? 'Más');

  /** Pending first (the oldest due date first), then the rest, newest first. */
  readonly visible = computed(() => {
    const f = this.filter();
    const list = this.payments().filter((p) => this.matches(p, f));
    const pending = list.filter((p) => p.status === 'PENDING').sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id);
    const rest = list.filter((p) => p.status !== 'PENDING').sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.id - a.id);
    return [...pending, ...rest];
  });

  readonly selectable = computed(() => this.visible().filter((p) => this.canSelect(p)));
  readonly selectedRows = computed(() => {
    const ids = this.selection();
    return this.payments().filter((p) => ids.has(p.id));
  });
  readonly selectedTotal = computed(() => this.selectedRows().reduce((sum, p) => sum + p.amount, 0));
  readonly allSelected = computed(() => {
    const rows = this.selectable();
    return rows.length > 0 && rows.every((p) => this.selection().has(p.id));
  });

  readonly selected = computed(() => {
    const id = this.openId();
    return id == null ? null : (this.payments().find((p) => p.id === id) ?? null);
  });

  readonly monthName = MONTHS[new Date().getMonth()];

  /** "Renovaciones automáticas cada día a las 6:00 · última ejecución hoy, 6:00 (3 cobros creados)". */
  readonly runText = computed(() => {
    const run = this.lastRun();
    let s = run?.scheduledTime ? `Renovaciones automáticas cada día a las ${run.scheduledTime}` : 'Renovaciones automáticas cada día';
    if (!run) return s;
    if (!run.finishedAt) return `${s} · todavía no se han ejecutado`;
    const n = run.chargesCreated ?? 0;
    const created = n === 0 ? 'sin cobros nuevos' : n === 1 ? '1 cobro creado' : `${n} cobros creados`;
    s += ` · última ejecución ${this.dayTime(run.finishedAt)} (${run.manual ? 'a mano · ' : ''}${created}`;
    s += run.errors ? ', con errores)' : ')';
    return s;
  });

  constructor() {
    const route = this.route.snapshot.queryParamMap;
    const qp = Number(route.get('clientId'));
    if (qp > 0) this.clientFilter.set(qp);
    // e.g. "Ver cobros pendientes" in the business overview: ?status=PENDING
    const status = (route.get('status') ?? '').toUpperCase();
    if (['ALL', 'PENDING', 'OVERDUE', 'NOTIFIED', 'PAID', 'REFUNDED', 'CANCELLED'].includes(status)) {
      this.filter.set(status as Filter);
    }

    const destroyRef = inject(DestroyRef);
    if (typeof window !== 'undefined' && window.matchMedia) {
      const mq = window.matchMedia(WIDE);
      this.wide.set(mq.matches);
      const onChange = (e: MediaQueryListEvent) => this.wide.set(e.matches);
      mq.addEventListener('change', onChange);
      destroyRef.onDestroy(() => mq.removeEventListener('change', onChange));
    }
    // The panel sticks right under the (sticky) page header: its height goes into --tb-h.
    afterNextRender(() => {
      const host = this.host.nativeElement;
      const topbar = host.querySelector<HTMLElement>('.topbar');
      if (!topbar || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => host.style.setProperty('--tb-h', `${topbar.offsetHeight}px`));
      observer.observe(topbar);
      destroyRef.onDestroy(() => observer.disconnect());
    });

    this.clientService.findAll().subscribe({
      next: (c) => this.clients.set(c),
      error: () => this.clients.set([]),
    });
    this.paymentService.bankDetails().subscribe({ next: (b) => this.bank.set(b), error: () => this.bank.set(null) });
    this.loadSummary();
    this.loadLastRun();
    this.load();
  }

  // ── Loading ───────────────────────────────────────────────────────────

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.paymentService.findAll({ clientId: this.clientFilter() }).subscribe({
      next: (p) => {
        this.payments.set(p);
        this.loading.set(false);
        this.pruneSelection();
        if (this.openId() != null && !p.some((x) => x.id === this.openId())) this.closePane(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  loadSummary(): void {
    this.paymentService.summary().subscribe({
      next: (s) => this.summary.set(s),
      error: () => this.summary.set(null),
    });
  }

  private loadLastRun(): void {
    this.paymentService.lastDailyRun().subscribe({ next: (r) => this.lastRun.set(r), error: () => this.lastRun.set(null) });
  }

  // ── Filters ───────────────────────────────────────────────────────────

  setFilter(f: Filter): void {
    this.moreOpen.set(false);
    // Pressing the chosen KPI or chip again shows everything.
    this.filter.set(this.filter() === f && f !== 'ALL' ? 'ALL' : f);
    this.pruneSelection();
  }

  setClient(value: number | string | null): void {
    const id = Number(value);
    this.clientFilter.set(id > 0 ? id : null);
    this.selection.set(new Set());
    this.load();
  }

  private matches(p: Payment, f: Filter): boolean {
    switch (f) {
      case 'ALL':
        return true;
      case 'OVERDUE':
        return p.status === 'PENDING' && p.overdue;
      case 'NOTIFIED':
        return this.notified(p);
      default:
        return p.status === f;
    }
  }

  // ── Row helpers ───────────────────────────────────────────────────────

  notified(p: Payment): boolean {
    return p.status === 'PENDING' && p.transferNotifiedAt != null;
  }

  /** Rows that "Recordar a los N" can remind now (not announced as transferred, not reminded today). */
  canSelect(p: Payment): boolean {
    return p.status === 'PENDING' && !p.transferNotifiedAt && !p.remindedToday;
  }

  primary(p: Payment): Primary {
    if (p.status === 'PAID') return 'REFUND';
    if (p.status !== 'PENDING') return null;
    if (p.transferNotifiedAt) return 'CONFIRM';
    if (p.overdue || p.failedAttempts > 0) return 'REMIND';
    return 'MARK_PAID';
  }

  fullName(c: Client): string {
    return `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
  }

  name(p: Payment): string {
    return p.clientName ?? `Cliente #${p.clientId}`;
  }

  firstName(p: Payment): string {
    return (p.clientName ?? '').split(' ')[0] || 'El cliente';
  }

  initials(name: string | null): string {
    return (name ?? '?')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }

  avatarTone(clientId: number): Tone {
    return AVATAR_TONES[clientId % AVATAR_TONES.length];
  }

  /** "Premium · octubre (1–31 oct)" for renewal charges; the concept for the rest. */
  conceptLabel(p: Payment): string {
    if (!p.planName || !p.periodStart) return p.concept;
    const start = this.date(p.periodStart);
    const range = this.periodRange(p);
    const months = !p.billingPeriod || p.billingPeriod === 'MONTHLY' ? MONTHS[start.getMonth()] : BILLING_PERIOD_LABEL[p.billingPeriod].toLowerCase();
    return `${p.planName} · ${months}${range ? ` (${range})` : ''}`;
  }

  /** Period of the charge; its end date is the start of the next one, so the last day is the one before. */
  periodRange(p: Payment, withYear = false): string {
    if (!p.periodStart) return '';
    const start = this.date(p.periodStart);
    if (!p.periodEnd) return this.short(start);
    let end = new Date(this.date(p.periodEnd).getTime() - DAY / 2);
    end = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    if (end < start) end = start;
    const year = withYear && end.getFullYear() !== new Date().getFullYear() ? ` ${end.getFullYear()}` : '';
    const days = Math.round((end.getTime() - start.getTime()) / DAY);
    if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
      return `${start.getDate()}–${end.getDate()} ${MON[end.getMonth()]}${year}`;
    }
    if (days > 62 && !withYear) return `${MON[start.getMonth()]}–${MON[end.getMonth()]}`;
    return `${this.short(start)}–${this.short(end)}${year}`;
  }

  money(n: number): string {
    return formatNumber(n, this.locale, Number.isInteger(n) ? '1.0-0' : '1.2-2') + ' €';
  }

  money2(n: number): string {
    return formatNumber(n, this.locale, '1.2-2') + ' €';
  }

  dueShort(p: Payment): string {
    return this.short(this.date(p.dueDate));
  }

  /** Second line of "Vence": relative for pending charges, what happened for the rest. */
  dueNote(p: Payment): { text: string; danger: boolean } {
    switch (p.status) {
      case 'PAID':
        return { text: p.paidAt ? `pagado ${this.dayWord(p.paidAt)}` : 'pagado', danger: false };
      case 'REFUNDED':
        return { text: p.refundedAt ? `devuelto ${this.dayWord(p.refundedAt)}` : 'devuelto', danger: false };
      case 'CANCELLED':
        return { text: 'anulado', danger: false };
      default: {
        const d = this.daysFromToday(this.date(p.dueDate));
        const text = d === 0 ? 'hoy' : d === 1 ? 'mañana' : d === -1 ? 'ayer' : d > 1 ? `en ${d} días` : `hace ${-d} días`;
        return { text, danger: d < 0 };
      }
    }
  }

  pill(p: Payment): { tone: Tone; text: string; icon?: string } {
    switch (p.status) {
      case 'PAID':
        return { tone: 'success', text: 'Pagado' };
      case 'REFUNDED':
        return { tone: 'violet', text: 'Devuelto' };
      case 'CANCELLED':
        return { tone: 'neutral', text: 'Anulado' };
      default:
        if (p.transferNotifiedAt) return { tone: 'info', text: 'Transf. avisada', icon: 'account_balance' };
        return p.overdue ? { tone: 'danger', text: 'Vencido' } : { tone: 'warning', text: 'Pendiente' };
    }
  }

  /** Second line of the state: the transfer notice, failed attempts, the last reminder or the method. */
  statusNote(p: Payment): Note | null {
    if (p.status === 'CANCELLED') return null;
    if (p.status !== 'PENDING') return this.methodNote(p);
    if (p.transferNotifiedAt) return { icon: null, text: this.dayTime(p.transferNotifiedAt) };
    if (p.failedAttempts > 0) {
      return { icon: 'credit_card_off', text: `${p.cardLast4 ? 'Tarjeta rechazada' : 'Pago rechazado'} (${p.failedAttempts})`, danger: true };
    }
    if (p.lastReminderAt) {
      return { icon: 'notifications', text: `${p.lastReminderAutomatic ? 'Aviso automático' : 'Recordado'} ${this.relDay(p.lastReminderAt)}` };
    }
    return { icon: null, text: 'Sin método todavía' };
  }

  methodText(p: Payment): string | null {
    return this.methodNote(p)?.text ?? null;
  }

  dueLong(p: Payment): string {
    return this.longDate(this.date(p.dueDate));
  }

  /** "hoy a las 9:14", "ayer a las 9:14", "el 6 oct a las 9:14". */
  notifiedWhen(p: Payment): string {
    if (!p.transferNotifiedAt) return '';
    const d = new Date(p.transferNotifiedAt);
    const diff = this.daysFromToday(d);
    const day = diff === 0 ? 'hoy' : diff === -1 ? 'ayer' : `el ${this.short(d)}`;
    return `${day} a las ${this.time(d)}`;
  }

  /** "VISA" → "Visa". */
  private brand(brand: string | null): string {
    if (!brand) return 'Tarjeta';
    return brand.charAt(0).toUpperCase() + brand.slice(1).toLowerCase();
  }

  private methodNote(p: Payment): Note | null {
    switch (p.method) {
      case 'CARD':
        return { icon: 'credit_card', text: p.cardLast4 ? `${this.brand(p.cardBrand)} ****${p.cardLast4}` : 'Tarjeta' };
      case 'BIZUM':
        // Stored masked ("*** *** 418")
        return { icon: 'smartphone', text: p.bizumPhone ? `Bizum · ${p.bizumPhone.replace(/(\*+\s*)+/, '••• ')}` : 'Bizum' };
      case 'TRANSFER':
        return { icon: 'account_balance', text: 'Transferencia' };
      case 'CASH':
        return { icon: 'payments', text: 'Efectivo' };
      default:
        return null;
    }
  }

  // ── Dates ─────────────────────────────────────────────────────────────

  /** 'YYYY-MM-DD' as a local date (no time zone shift). */
  private date(iso: string): Date {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  private short(d: Date): string {
    return `${d.getDate()} ${MON[d.getMonth()]}`;
  }

  private longDate(d: Date): string {
    return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
  }

  private daysFromToday(d: Date): number {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - today.getTime()) / DAY);
  }

  /** "hoy", "ayer" or "6 oct". */
  private dayWord(instant: string): string {
    const d = new Date(instant);
    const diff = this.daysFromToday(d);
    return diff === 0 ? 'hoy' : diff === -1 ? 'ayer' : this.short(d);
  }

  /** "hoy", "ayer" or "el 6 oct". */
  private relDay(instant: string): string {
    const d = new Date(instant);
    const diff = this.daysFromToday(d);
    return diff === 0 ? 'hoy' : diff === -1 ? 'ayer' : `el ${this.short(d)}`;
  }

  private time(d: Date): string {
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** "hoy, 9:14", "ayer, 8:00", "6 oct, 8:00". */
  dayTime(instant: string): string {
    const d = new Date(instant);
    const diff = this.daysFromToday(d);
    const day = diff === 0 ? 'hoy' : diff === -1 ? 'ayer' : this.short(d);
    return `${day}, ${this.time(d)}`;
  }

  /** Timeline: "hoy 9:14", "ayer 8:00", "6 oct". */
  historyWhen(instant: string | null): string {
    if (!instant) return '';
    const d = new Date(instant);
    const diff = this.daysFromToday(d);
    if (diff === 0) return `hoy ${this.time(d)}`;
    if (diff === -1) return `ayer ${this.time(d)}`;
    return d.getFullYear() === new Date().getFullYear() ? this.short(d) : this.longDate(d);
  }

  // ── Panel ─────────────────────────────────────────────────────────────

  open(p: Payment, focusMethod = false): void {
    this.menuFor.set(null);
    if (this.openId() !== p.id) {
      this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.openId.set(p.id);
      this.payMethod.set('TRANSFER');
      this.payNotes.set('');
      this.loadReminders(p.id);
    }
    afterNextRender(
      () => {
        const pane = this.paneEl()?.nativeElement;
        if (!pane) return;
        const target = focusMethod ? pane.querySelector<HTMLElement>('input[name="pay-method"]:checked') : null;
        if (target) target.focus();
        else if (!this.wide()) pane.focus();
      },
      { injector: this.injector },
    );
  }

  /** Click on a row (outside its controls) opens it. */
  rowClick(event: MouseEvent, p: Payment): void {
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, select, label, [role="menu"]')) return;
    this.open(p);
  }

  closePane(restoreFocus = true): void {
    this.openId.set(null);
    this.reminders.set(null);
    if (restoreFocus && this.returnFocus?.isConnected) this.returnFocus.focus();
    this.returnFocus = null;
  }

  private loadReminders(id: number): void {
    this.reminders.set(null);
    this.paymentService.reminders(id).subscribe({
      next: (r) => {
        if (this.openId() === id) this.reminders.set(r);
      },
      error: () => {
        if (this.openId() === id) this.reminders.set([]);
      },
    });
  }

  /** Line of the panel about reminders: the last one, or none yet. */
  reminderLine(p: Payment): string {
    if (!p.lastReminderAt) return 'Todavía no se le ha avisado';
    const kind = p.lastReminderAutomatic ? 'automático' : 'enviado por ti';
    return `Último aviso: ${kind}, ${this.dayTime(p.lastReminderAt)}`;
  }

  /** Account the client transfers to, masked: "ES12 •••• 4471" (null for the example account). */
  maskedIban(): string | null {
    const b = this.bank();
    if (!b || b.example) return null;
    const iban = b.iban.replace(/\s+/g, '');
    return iban.length > 8 ? `${iban.slice(0, 4)} •••• ${iban.slice(-4)}` : iban;
  }

  paneSubtitle(p: Payment): string {
    const parts: string[] = [];
    if (p.planName) {
      parts.push(p.planName);
      if (p.billingPeriod) parts.push(BILLING_PERIOD_LABEL[p.billingPeriod].toLowerCase());
      parts.push(`cobro #${p.id}`);
    } else {
      parts.push(`Cobro #${p.id}`, 'creado a mano');
    }
    return parts.join(' · ');
  }

  paneStatus(p: Payment): { tone: Tone; text: string } {
    if (this.notified(p)) return { tone: 'info', text: 'Transferencia avisada' };
    const pill = this.pill(p);
    return { tone: pill.tone, text: pill.text };
  }

  history(p: Payment): HistoryItem[] {
    const items: HistoryItem[] = [];
    if (p.status === 'CANCELLED') items.push({ tone: 'neutral', text: 'Cobro anulado', at: null });
    if (p.refundedAt) items.push({ tone: 'violet', text: 'Pago devuelto al cliente', at: p.refundedAt });
    if (p.paidAt) {
      const how =
        p.method === 'TRANSFER' ? 'Transferencia confirmada' :
        p.method === 'CASH' ? 'Cobrado en efectivo' :
        p.method === 'CARD' ? `Pagado con tarjeta${p.cardLast4 ? ` ****${p.cardLast4}` : ''}` :
        p.method === 'BIZUM' ? 'Pagado con Bizum' : 'Pagado';
      items.push({ tone: 'success', text: how, at: p.paidAt });
    }
    if (p.transferNotifiedAt) items.push({ tone: 'info', text: `${this.firstName(p)} avisó de la transferencia`, at: p.transferNotifiedAt });
    if (p.failedAttempts > 0 && p.lastAttemptAt) {
      const reason = p.lastFailureReason ? `: ${p.lastFailureReason}` : '';
      items.push({ tone: 'danger', text: `Pago rechazado (${p.failedAttempts})${reason}`, at: p.lastAttemptAt });
    }
    for (const r of this.reminders() ?? []) {
      const via = r.automatic ? 'Aviso push' : r.channel === 'PUSH_EMAIL' ? 'Recordatorio (push y email)' : 'Recordatorio push';
      items.push({ tone: 'warning', text: `${via}: "${r.title}"`, at: r.sentAt });
    }
    items.push({ tone: 'neutral', text: p.subscriptionId ? 'Cobro creado por la renovación' : 'Cobro creado a mano', at: p.createdAt });
    // Newest first; the cancellation (no time) stays on top.
    return items.sort((a, b) => (b.at ?? '9999').localeCompare(a.at ?? '9999'));
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.menuFor() != null) {
      const id = this.menuFor();
      this.menuFor.set(null);
      this.host.nativeElement.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`)?.focus();
      return;
    }
    if (this.moreOpen()) {
      this.moreOpen.set(false);
      return;
    }
    if (this.showCreate()) return;
    if (this.openId() != null) this.closePane();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.menu-wrap')) this.menuFor.set(null);
    if (!target?.closest('.more')) this.moreOpen.set(false);
  }

  /** Keeps Tab inside the panel while it covers the page (dialog below wide desktop). */
  trapFocus(event: KeyboardEvent): void {
    if (this.wide() || event.key !== 'Tab') return;
    const pane = this.paneEl()?.nativeElement;
    if (!pane) return;
    const focusable = Array.from(
      pane.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])'),
    ).filter((el) => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === pane)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // ── Menu ⋯ ────────────────────────────────────────────────────────────

  toggleMenu(p: Payment): void {
    this.menuFor.set(this.menuFor() === p.id ? null : p.id);
    if (this.menuFor() === p.id) {
      afterNextRender(
        () => this.host.nativeElement.querySelector<HTMLElement>(`#menu-${p.id} [role="menuitem"]:not([disabled])`)?.focus(),
        { injector: this.injector },
      );
    }
  }

  menuKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  copyLink(): void {
    this.menuFor.set(null);
    const url = `${location.origin}/client/subscription`;
    const done = () => this.notify.success('Enlace copiado: el cliente entra con su cuenta y paga desde «Suscripción y pagos».');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(done, () => this.notify.error(`No se pudo copiar. El enlace es ${url}`));
    } else {
      this.notify.error(`No se pudo copiar. El enlace es ${url}`);
    }
  }

  // ── Selection ─────────────────────────────────────────────────────────

  isSelected(p: Payment): boolean {
    return this.selection().has(p.id);
  }

  toggleSelect(p: Payment): void {
    const next = new Set(this.selection());
    if (next.has(p.id)) next.delete(p.id);
    else next.add(p.id);
    this.selection.set(next);
  }

  toggleAll(): void {
    this.selection.set(this.allSelected() ? new Set() : new Set(this.selectable().map((p) => p.id)));
  }

  clearSelection(): void {
    this.selection.set(new Set());
  }

  /** Only rows still visible and selectable stay selected. */
  private pruneSelection(): void {
    const keep = new Set(this.selectable().map((p) => p.id));
    const current = this.selection();
    if ([...current].some((id) => !keep.has(id))) this.selection.set(new Set([...current].filter((id) => keep.has(id))));
  }

  // ── Actions ───────────────────────────────────────────────────────────

  private replace(updated: Payment): void {
    this.payments.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    this.pruneSelection();
    this.loadSummary();
    this.dashboard.notifyChanged();
  }

  runPrimary(p: Payment): void {
    switch (this.primary(p)) {
      case 'CONFIRM':
        this.markPaid(p, 'TRANSFER', '');
        break;
      case 'REMIND':
        this.remind(p);
        break;
      case 'MARK_PAID':
        this.open(p, true);
        break;
      case 'REFUND':
        this.refund(p);
        break;
    }
  }

  /** From the panel: transfer or cash, with the trainer's notes. */
  confirmFromPane(p: Payment): void {
    this.markPaid(p, this.payMethod(), this.payNotes().trim());
  }

  private markPaid(p: Payment, method: 'TRANSFER' | 'CASH', notes: string): void {
    this.busyId.set(p.id);
    const request$ = method === 'TRANSFER'
      ? this.paymentService.markTransferPaid(p.id, notes)
      : this.paymentService.markCashPaid(p.id, notes);
    request$.subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        this.payNotes.set('');
        this.notify.success(method === 'TRANSFER' ? 'Transferencia confirmada' : 'Cobro en efectivo registrado');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo registrar el cobro.');
      },
    });
  }

  remind(p: Payment): void {
    this.menuFor.set(null);
    this.busyId.set(p.id);
    this.paymentService.remind(p.id).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        if (this.openId() === p.id) this.loadReminders(p.id);
        this.notify.success(`Recordatorio enviado a ${this.firstName(p)}`);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo enviar el recordatorio.');
      },
    });
  }

  remindSelected(): void {
    const ids = [...this.selection()];
    if (!ids.length) return;
    this.reminding.set(true);
    this.paymentService.remindMany(ids).subscribe({
      next: (r) => {
        this.reminding.set(false);
        const byId = new Map(r.reminded.map((p) => [p.id, p]));
        this.payments.update((list) => list.map((p) => byId.get(p.id) ?? p));
        this.selection.set(new Set());
        this.loadSummary();
        const open = this.openId();
        if (open != null && byId.has(open)) this.loadReminders(open);
        const n = r.reminded.length;
        if (n) this.notify.success(n === 1 ? 'Recordatorio enviado a 1 cliente' : `Recordatorio enviado a ${n} clientes`);
        if (r.skipped.length) {
          const reasons = [...new Set(r.skipped.map((s) => s.reason))].join('. ');
          this.notify.error(`${r.skipped.length === 1 ? '1 cobro sin recordar' : `${r.skipped.length} cobros sin recordar`}: ${reasons}.`);
        }
      },
      error: (err) => {
        this.reminding.set(false);
        this.notify.error(err, 'No se pudieron enviar los recordatorios.');
      },
    });
  }

  async cancel(p: Payment): Promise<void> {
    this.menuFor.set(null);
    if (!await this.confirmer.ask(`¿Anular el cobro "${p.concept}" de ${p.clientName ?? 'este cliente'}?`)) return;
    this.busyId.set(p.id);
    this.paymentService.cancel(p.id).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        this.notify.success('Cobro anulado');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo anular el cobro.');
      },
    });
  }

  async refund(p: Payment): Promise<void> {
    if (!await this.confirmer.ask(`¿Devolver ${this.money2(p.amount)} a ${p.clientName ?? 'este cliente'}?`)) return;
    this.busyId.set(p.id);
    this.paymentService.refund(p.id).subscribe({
      next: (updated) => {
        this.replace(updated);
        this.busyId.set(null);
        this.notify.success('Pago devuelto');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo devolver el pago.');
      },
    });
  }

  // ── Create ────────────────────────────────────────────────────────────

  openCreate(): void {
    this.newClientId = this.clientFilter();
    this.newAmount = null;
    this.newConcept = '';
    this.newDueDate = isoDate();
    this.createError.set(null);
    this.showCreate.set(true);
  }

  create(): void {
    const clientId = Number(this.newClientId);
    const amount = Number(this.newAmount);
    const concept = this.newConcept.trim();
    if (!clientId) return this.createError.set('Selecciona un cliente.');
    if (!amount || amount <= 0) return this.createError.set('El importe debe ser mayor que 0.');
    if (!concept) return this.createError.set('Indica el concepto del cobro.');
    this.createError.set(null);
    this.creating.set(true);
    this.paymentService
      .create({ clientId, amount, concept, dueDate: this.newDueDate || undefined })
      .subscribe({
        next: () => {
          this.creating.set(false);
          this.showCreate.set(false);
          this.notify.success('Cobro creado');
          this.load();
          this.loadSummary();
          this.dashboard.notifyChanged();
        },
        error: (err) => {
          this.creating.set(false);
          this.notify.error(err, 'No se pudo crear el cobro.');
        },
      });
  }

  // ── Daily jobs ────────────────────────────────────────────────────────

  runJobs(): void {
    this.runningJobs.set(true);
    this.taskService.runDailyJobs().subscribe({
      next: (r) => {
        this.runningJobs.set(false);
        this.notify.success(
          `Renovaciones procesadas: ${r.subscriptionsProcessed} · Revisiones creadas: ${r.reviewTasksCreated}`,
        );
        const failed = dailyJobErrors(r);
        if (failed) this.notify.error(failed);
        this.load();
        this.loadSummary();
        this.loadLastRun();
        this.dashboard.notifyChanged();
      },
      error: (err) => {
        this.runningJobs.set(false);
        this.notify.error(err, 'No se pudieron ejecutar las renovaciones.');
      },
    });
  }
}
