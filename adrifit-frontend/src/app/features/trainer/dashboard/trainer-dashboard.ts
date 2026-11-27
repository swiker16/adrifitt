import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { catchError, concatMap, from, interval, map, of, toArray } from 'rxjs';
import { DashboardService } from '../../../core/services/dashboard.service';
import { MessageService } from '../../../core/services/message.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import { AtRiskClient, TrainerDashboard as TrainerDashboardData } from '../../../shared/models/dashboard.model';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import { ImportInvitesBanner } from '../../../shared/components/import-invites-banner';
import {
  InboxGroup,
  InboxItem,
  WeekCell,
  avatarTone,
  riskReason,
  buildInbox,
  busiestDay,
  euros,
  fullName,
  inboxCounts,
  initials,
  longDate,
  weekCells,
  monthCells,
} from './today-inbox';

type Filter = 'all' | Exclude<InboxGroup, 'other'>;

/** Rows of the pending list before "Ver N más". */
const PAGE = 8;
/** Clients at risk shown before "Ver todos". */
const RISK_ROWS = 5;
const DEFAULT_MESSAGE =
  'Hola {nombre}, ¿cómo vas? He visto que estas semanas te está costando más seguir el plan. ' +
  '¿Te viene bien que lo ajustemos juntos para que te resulte más fácil?';

/**
 * Trainer's "Hoy" (mockup 05): greeting, 4 KPIs, everything pending in one list with the action that
 * resolves it, clients at risk of dropping out and this week's reviews and payments.
 */
@Component({
  selector: 'app-trainer-dashboard',
  imports: [RouterLink, MatIconModule, ReactiveFormsModule, A11yModule, LibraryMenu, ImportInvitesBanner],
  templateUrl: './trainer-dashboard.html',
  styleUrl: './trainer-dashboard.scss',
})
export class TrainerDashboard {
  private readonly dashboardService = inject(DashboardService);
  private readonly messages = inject(MessageService);
  private readonly notify = inject(NotifyService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly euros = euros;
  readonly initials = initials;
  readonly fullName = fullName;
  readonly avatarTone = avatarTone;
  readonly longDate = longDate;

  readonly now = signal(new Date());
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly data = signal<TrainerDashboardData | null>(null);

  // ── Header ──
  readonly dateLine = computed(() =>
    this.now().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
  readonly greeting = computed(() => {
    const h = this.now().getHours();
    return h >= 6 && h < 14 ? 'Buenos días' : h >= 14 && h < 21 ? 'Buenas tardes' : 'Buenas noches';
  });
  readonly displayName = computed(() => {
    const u = this.auth.user()?.username ?? '';
    return u ? u.charAt(0).toUpperCase() + u.slice(1) : 'entrenador';
  });

  // ── Pending list ──
  readonly items = computed(() => {
    const d = this.data();
    return d ? buildInbox(d, this.now()) : [];
  });
  readonly counts = computed(() => {
    const d = this.data();
    return d ? inboxCounts(d, this.now()) : { all: 0, checkins: 0, payments: 0, messages: 0 };
  });
  /** Rough time to clear the list, in steps of 5 minutes. */
  readonly minutes = computed(() => {
    const total = this.items().reduce((s, i) => s + i.minutes, 0);
    return Math.max(5, Math.round(total / 5) * 5);
  });
  readonly filter = signal<Filter>('all');
  readonly filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'Todo' },
    { key: 'checkins', label: 'Seguimientos' },
    { key: 'payments', label: 'Cobros' },
    { key: 'messages', label: 'Mensajes' },
  ];
  readonly filtered = computed(() => {
    const f = this.filter();
    return f === 'all' ? this.items() : this.items().filter((i) => i.group === f);
  });
  readonly expanded = signal(false);
  readonly shown = computed(() => (this.expanded() ? this.filtered() : this.filtered().slice(0, PAGE)));
  readonly hiddenCount = computed(() => this.filtered().length - this.shown().length);
  /** The lists bring 20 rows each: there are more than the ones listed. */
  readonly beyondList = computed(() => {
    const f = this.filter();
    const total = f === 'all' ? this.counts().all : this.counts()[f];
    return Math.max(0, total - this.filtered().length);
  });
  /** Row whose ⋯ menu is open (it goes above the next rows). */
  readonly raised = signal<string | null>(null);

  // ── KPIs ──
  readonly collectedPct = computed(() => {
    const d = this.data();
    if (!d) return null;
    const expected = (d.revenueThisMonth ?? 0) + (d.pendingThisMonthAmount ?? 0);
    return expected > 0 ? Math.round(((d.revenueThisMonth ?? 0) * 100) / expected) : null;
  });
  readonly checkInPct = computed(() => {
    const d = this.data();
    if (!d || !d.checkInsDueThisWeek) return null;
    return Math.round((d.checkInsSentThisWeek * 100) / d.checkInsDueThisWeek);
  });

  // ── At risk ──
  readonly atRisk = computed(() => this.data()?.atRiskClients ?? []);
  readonly riskAll = signal(false);
  readonly riskShown = computed(() => (this.riskAll() ? this.atRisk() : this.atRisk().slice(0, RISK_ROWS)));
  readonly reachable = computed(() => this.atRisk().filter((c) => c.messagingEnabled));

  // ── Month calendar ──
  readonly week = computed(() => weekCells(this.data()?.weekAgenda ?? [], this.now()));
  readonly weekNote = computed(() => busiestDay(this.week()));
  readonly month = computed(() => monthCells(this.data()?.weekAgenda ?? [], this.now()));
  readonly monthTitle = computed(() => this.now().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }));
  readonly letters = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
  /** Due from today to the end of the month. */
  readonly monthDue = computed(() => {
    const cells = this.month().filter((c): c is WeekCell => !!c && c.state !== 'past');
    return {
      reviews: cells.reduce((s, c) => s + c.dueReviews, 0),
      payments: cells.reduce((s, c) => s + c.duePayments, 0),
    };
  });

  // ── Income of the month ──
  readonly income = computed(() => {
    const d = this.data();
    if (!d) return null;
    const collected = d.revenueThisMonth ?? 0;
    const pending = d.pendingThisMonthAmount ?? 0;
    return { collected, pending, expected: collected + pending, overdue: d.overduePaymentsCount ?? 0, mrr: d.monthlyRecurringRevenue ?? 0 };
  });
  readonly dayOpen = signal<WeekCell | null>(null);

  // ── Message to the clients at risk ──
  readonly composeOpen = signal(false);
  readonly recipients = signal<Set<number>>(new Set());
  readonly sending = signal(false);
  readonly sendTried = signal(false);
  readonly message = new FormControl(DEFAULT_MESSAGE, {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(3900)],
  });

  constructor() {
    this.load();
    // The counters of the menu change with what is done in other pages: refresh when they say so, and
    // every 2 minutes while the page is open (new check-ins and messages, the "hace 5 min" ages).
    this.dashboardService.changed$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(true));
    interval(120_000).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(true));
  }

  load(quiet = false): void {
    if (!quiet) {
      this.loading.set(true);
      this.error.set(false);
    }
    this.dashboardService.getTrainerDashboard().subscribe({
      next: (d) => {
        this.now.set(new Date());
        this.data.set(d);
        this.loading.set(false);
        this.error.set(false);
      },
      error: () => {
        this.loading.set(false);
        if (!this.data()) this.error.set(true);
      },
    });
  }

  setFilter(f: Filter): void {
    this.filter.set(f);
    this.expanded.set(false);
  }

  countOf(f: Filter): number {
    return f === 'all' ? this.counts().all : this.counts()[f];
  }

  moreActions(item: InboxItem): MenuAction[] {
    return item.more.map((m, i) => ({ key: String(i), label: m.label, icon: i === 0 ? 'open_in_new' : 'person' }));
  }

  pickMore(item: InboxItem, key: string): void {
    const target = item.more[Number(key)];
    if (target) this.router.navigate(target.link, { queryParams: target.query });
  }

  // ── At risk ──

  /** KPI "Clientes en riesgo": brings its card into view (scrolling only the page, see note in the routine editor). */
  goToRisk(card: HTMLElement): void {
    const scroller = card.closest('.main') as HTMLElement | null;
    const top = card.getBoundingClientRect().top - (scroller?.getBoundingClientRect().top ?? 0) - 16;
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (scroller) scroller.scrollBy({ top, behavior: smooth ? 'smooth' : 'auto' });
    card.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }

  riskReason(c: AtRiskClient): string {
    return riskReason(c);
  }

  /** Bar heights (%) of the last 4 weeks over the days of its routine. */
  spark(c: AtRiskClient): number[] {
    const max = Math.max(c.routineDaysPerWeek ?? 0, ...c.weeklyTraining, 1);
    return c.weeklyTraining.map((v) => Math.max(8, Math.round((v * 100) / max)));
  }

  sparkLabel(c: AtRiskClient): string {
    return `Días entrenados en las últimas 4 semanas: ${c.weeklyTraining.join(', ')}`;
  }

  // ── This week ──

  cellLabel(c: WeekCell): string {
    const parts = [
      c.reviews ? `${c.reviews} ${c.reviews === 1 ? 'revisión' : 'revisiones'}` : '',
      c.payments ? `${c.payments} ${c.payments === 1 ? 'cobro' : 'cobros'}` : '',
    ].filter(Boolean);
    return `${longDate(c.date)}: ${parts.length ? parts.join(' y ') : 'nada'}${c.state === 'past' && parts.length ? ' hechos' : ''}`;
  }

  openDay(c: WeekCell): void {
    if (c.items.length) this.dayOpen.set(c);
  }

  dayGroups(c: WeekCell): { title: string; tone: string; items: WeekCell['items']; total: number | null }[] {
    const of = (types: string[]) => c.items.filter((i) => types.includes(i.type));
    const sum = (list: WeekCell['items']) => list.reduce((s, i) => s + (i.amount ?? 0), 0);
    const reviews = of(['REVIEW']);
    const payments = of(['PAYMENT']);
    const reviewsDone = of(['REVIEW_DONE']);
    const paid = of(['PAYMENT_DONE']);
    return [
      { title: 'Revisiones previstas', tone: 'brand', items: reviews, total: null },
      { title: 'Cobros previstos', tone: 'success', items: payments, total: payments.length ? sum(payments) : null },
      { title: 'Seguimientos revisados', tone: 'brand', items: reviewsDone, total: null },
      { title: 'Cobrado', tone: 'success', items: paid, total: paid.length ? sum(paid) : null },
    ].filter((g) => g.items.length);
  }

  // ── Message to the clients at risk ──

  openCompose(): void {
    this.recipients.set(new Set(this.reachable().map((c) => c.clientId)));
    this.sendTried.set(false);
    this.composeOpen.set(true);
  }

  toggleRecipient(id: number): void {
    this.recipients.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  send(): void {
    this.sendTried.set(true);
    const ids = [...this.recipients()];
    if (this.message.invalid || !ids.length || this.sending()) return;
    const template = this.message.value.trim();
    const people = this.reachable().filter((c) => ids.includes(c.clientId));
    this.sending.set(true);
    from(people)
      .pipe(
        concatMap((c) =>
          this.messages.sendToClient(c.clientId, template.replace(/\{nombre\}/gi, c.clientFirstName?.trim() || '')).pipe(
            map(() => null as string | null),
            catchError(() => of(fullName(c.clientFirstName, c.clientLastName))),
          ),
        ),
        toArray(),
      )
      .subscribe((failed) => {
        this.sending.set(false);
        const notSent = failed.filter((f): f is string => !!f);
        const ok = people.length - notSent.length;
        if (ok) this.dashboardService.notifyChanged();
        if (!notSent.length) {
          this.notify.success(ok === 1 ? 'Mensaje enviado.' : `Mensaje enviado a ${ok} clientes.`);
          this.composeOpen.set(false);
        } else {
          this.notify.error(`No se pudo enviar a ${notSent.join(', ')}.` + (ok ? ` Sí se envió a ${ok}.` : ''));
          // Leave only the ones that failed selected, to retry.
          this.recipients.set(new Set(people.filter((c) => notSent.includes(fullName(c.clientFirstName, c.clientLastName))).map((c) => c.clientId)));
        }
      });
  }
}
