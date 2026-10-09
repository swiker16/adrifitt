import { Component, LOCALE_ID, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { formatNumber } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Subscription } from 'rxjs';
import { PlanService } from '../../../core/services/plan.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import {
  BILLING_PERIODS,
  BILLING_PERIOD_LABEL,
  BillingPeriod,
  Plan,
  PlanFunctionKey,
  PlanPeriodPrice,
  PlanSubscriber,
  planIcon,
  splitFeature,
} from '../../../shared/models/plan.model';

type Tone = 'brand' | 'info' | 'violet' | 'success' | 'warning' | 'danger';
type Tab = 'ACTIVE' | 'PAUSED';

/** Rows shown before "Ver los N clientes". */
const LIMIT = 8;
const AVATAR_TONES: Tone[] = ['brand', 'info', 'success', 'violet', 'warning', 'danger'];
const MON = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Price suffix of each period card ("840 € /año"). */
const SHORT_SUFFIX: Record<BillingPeriod, string> = { MONTHLY: '/mes', QUARTERLY: '/trim.', SEMIANNUAL: '/sem.', ANNUAL: '/año' };

/** What the plan unlocks in the app, in the mockup's order. */
const FUNCTIONS: { key: PlanFunctionKey; icon: string; label: string }[] = [
  { key: 'messagingEnabled', icon: 'chat', label: 'Chat con el coach' },
  { key: 'analyticsEnabled', icon: 'insights', label: 'Analíticas de evolución' },
  { key: 'pdfExportEnabled', icon: 'picture_as_pdf', label: 'Exportación a PDF' },
  { key: 'bodyMeasurements', icon: 'straighten', label: 'Medidas corporales' },
  { key: 'prioritySupport', icon: 'support_agent', label: 'Soporte prioritario' },
];

interface PeriodCard {
  period: BillingPeriod;
  label: string;
  suffix: string;
  /** Null when the plan doesn't offer this period. */
  price: PlanPeriodPrice | null;
  active: number;
  paused: number;
}

interface Row {
  sub: PlanSubscriber;
  name: string;
  initials: string;
  tone: Tone;
  /** "Mensual · desde mar 2026", "Mensual · cobro vencido"… */
  line: string;
  lineTone: 'danger' | null;
  /** "renueva 7 nov", "termina 20 oct", "en pausa". */
  when: string;
  whenTone: 'warning' | null;
}

/**
 * Screen 34 · Plan detail (trainer): prices per period with how many clients pay each one, what the
 * plan includes, its functions in the app, the plan's business (clients, MRR, average, special prices)
 * and the clients that have it.
 */
@Component({
  selector: 'app-plan-details',
  imports: [RouterLink, MatIconModule],
  templateUrl: './plan-details.html',
  styleUrl: './plan-details.scss',
})
export class PlanDetails {
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);
  readonly isTest = inject(AuthService).isTestAccount;

  readonly id = input.required<string>();

  readonly plan = signal<Plan | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  /** Clients with the plan; null while loading. */
  readonly subs = signal<PlanSubscriber[] | null>(null);
  readonly subsError = signal(false);
  /** MRR of every plan (for "% del total"); null if unknown. */
  readonly totalMrr = signal<number | null>(null);
  readonly busy = signal<'toggle' | 'duplicate' | null>(null);
  readonly tab = signal<Tab>('ACTIVE');
  readonly expanded = signal(false);

  readonly functions = FUNCTIONS;
  readonly limit = LIMIT;
  private requests: Subscription[] = [];

  readonly icon = computed(() => {
    const p = this.plan();
    return p ? planIcon(p) : 'workspace_premium';
  });
  readonly featureItems = computed(() => (this.plan()?.features ?? []).map(splitFeature));

  readonly activeSubs = computed(() => (this.subs() ?? []).filter((s) => s.status === 'ACTIVE'));
  readonly pausedSubs = computed(() => (this.subs() ?? []).filter((s) => s.status === 'PAUSED'));

  /** Clients and income: from the plan's stats, or from the list if the stats are missing. */
  readonly kpi = computed(() => {
    const p = this.plan();
    const subs = this.subs();
    const active = this.activeSubs();
    const activeCount = p?.stats?.activeClients ?? active.length;
    const paused = p?.stats?.pausedClients ?? this.pausedSubs().length;
    const mrr = p?.stats?.mrr ?? active.reduce((n, s) => n + s.monthlyEquivalent, 0);
    const total = this.totalMrr();
    return {
      active: activeCount,
      paused,
      mrr,
      share: total && total > 0 ? Math.round((mrr * 100) / total) : null,
      average: activeCount > 0 ? mrr / activeCount : null,
      special: subs ? active.filter((s) => s.customPrice != null).length : null,
    };
  });

  /** The 4 periods, offered or not, with how many clients pay each one. */
  readonly periodCards = computed<PeriodCard[]>(() => {
    const p = this.plan();
    const subs = this.subs() ?? [];
    return BILLING_PERIODS.map((period) => ({
      period,
      label: BILLING_PERIOD_LABEL[period],
      suffix: SHORT_SUFFIX[period],
      price: p?.prices.find((pp) => pp.period === period) ?? null,
      active: subs.filter((s) => s.billingPeriod === period && s.status === 'ACTIVE').length,
      paused: subs.filter((s) => s.billingPeriod === period && s.status === 'PAUSED').length,
    }));
  });

  /** The offered period with the biggest saving (none if nothing saves). */
  readonly bestPeriod = computed<BillingPeriod | null>(() => {
    let best: PlanPeriodPrice | null = null;
    for (const pp of this.plan()?.prices ?? []) {
      if (pp.savingPercent > 0 && (!best || pp.savingPercent >= best.savingPercent)) best = pp;
    }
    return best?.period ?? null;
  });

  /** Clients of the tab: overdue first, then the ones leaving, then the rest (by name, from the server). */
  readonly rows = computed<Row[]>(() => {
    const list = this.tab() === 'ACTIVE' ? this.activeSubs() : this.pausedSubs();
    const rank = (s: PlanSubscriber) => (s.hasOverduePayment ? 0 : s.cancelAtPeriodEnd ? 1 : 2);
    return [...list].sort((a, b) => rank(a) - rank(b)).map((s) => this.row(s));
  });
  readonly visibleRows = computed(() => (this.expanded() ? this.rows() : this.rows().slice(0, LIMIT)));

  constructor() {
    effect(() => {
      const id = Number(this.id());
      untracked(() => this.load(id));
    });
  }

  load(id = Number(this.id())): void {
    this.requests.forEach((r) => r.unsubscribe());
    this.loading.set(true);
    this.error.set(false);
    this.plan.set(null);
    this.expanded.set(false);
    this.tab.set('ACTIVE');
    this.requests = [
      this.planService.findById(id).subscribe({
        next: (p) => {
          this.plan.set(p);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(true);
          this.loading.set(false);
        },
      }),
      // Every plan's MRR, only for "X % del total": the page works without it.
      this.planService.findAll(false).subscribe({
        next: (plans) => this.totalMrr.set(plans.reduce((n, p) => n + (p.stats?.mrr ?? 0), 0)),
        error: () => this.totalMrr.set(null),
      }),
    ];
    this.loadSubscribers(id);
  }

  loadSubscribers(id = Number(this.id())): void {
    this.subs.set(null);
    this.subsError.set(false);
    this.requests.push(
      this.planService.subscribers(id).subscribe({
        next: (list) => this.subs.set(list),
        error: () => {
          this.subs.set([]);
          this.subsError.set(true);
        },
      }),
    );
  }

  // ── Actions ─────────────────────────────────────────────────────────────

  toggleActive(): void {
    const p = this.plan();
    if (!p || this.busy()) return;
    this.busy.set('toggle');
    const request = p.active ? this.planService.deactivate(p.id) : this.planService.activate(p.id);
    request.subscribe({
      next: (updated) => {
        this.plan.set(updated);
        this.busy.set(null);
        this.notify.success(
          updated.active
            ? `«${updated.name}» ya se ofrece a los clientes.`
            : `«${updated.name}» ya no se ofrece a clientes nuevos; quien lo tiene lo conserva.`,
        );
      },
      error: (err) => {
        this.busy.set(null);
        this.notify.error(err, p.active ? 'No se pudo desactivar el plan.' : 'No se pudo activar el plan.');
      },
    });
  }

  /** Inactive copy "Premium (copia)": opens it in the editor to change what differs. */
  duplicate(): void {
    const p = this.plan();
    if (!p || this.busy()) return;
    this.busy.set('duplicate');
    this.planService.duplicate(p.id).subscribe({
      next: (copy) => {
        this.busy.set(null);
        this.notify.success(`Copia creada: «${copy.name}», inactiva hasta que la actives.`);
        this.router.navigate(['/trainer/plans', copy.id, 'edit']);
      },
      error: (err) => {
        this.busy.set(null);
        this.notify.error(err, 'No se pudo duplicar el plan.');
      },
    });
  }

  setTab(tab: Tab): void {
    this.tab.set(tab);
    this.expanded.set(false);
  }

  /** Arrow keys move between the two tabs. */
  tabKey(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next: Tab = event.key === 'Home' ? 'ACTIVE' : event.key === 'End' ? 'PAUSED' : this.tab() === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    this.setTab(next);
    (event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
  }

  // ── Formatting ──────────────────────────────────────────────────────────

  money(n: number): string {
    return formatNumber(n, this.locale, Number.isInteger(n) ? '1.0-0' : '1.2-2') + ' €';
  }

  /** Always with cents ("85,00 €"): an average. */
  money2(n: number): string {
    return formatNumber(n, this.locale, '1.2-2') + ' €';
  }

  clients(n: number): string {
    return `${n} ${n === 1 ? 'cliente' : 'clientes'}`;
  }

  private row(s: PlanSubscriber): Row {
    const name = `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || 'Cliente';
    const period = BILLING_PERIOD_LABEL[s.billingPeriod];
    const today = new Date();
    const start = parseDate(s.startDate);
    let note: string;
    if (s.hasOverduePayment) note = 'cobro vencido';
    else if (s.cancelAtPeriodEnd) note = 'cancela al final del periodo';
    else if (start && start.getFullYear() === today.getFullYear() && start.getMonth() === today.getMonth()) note = 'nuevo este mes';
    else note = start ? `desde ${MON[start.getMonth()]} ${start.getFullYear()}` : '';
    let when: string;
    if (s.status === 'PAUSED') when = 'en pausa';
    else if (s.cancelAtPeriodEnd) when = `termina ${this.day(s.renewalDate)}`;
    else when = `renueva ${this.day(s.renewalDate)}`;
    return {
      sub: s,
      name,
      initials: initials(s.firstName, s.lastName),
      tone: AVATAR_TONES[s.clientId % AVATAR_TONES.length],
      line: note ? `${period} · ${note}` : period,
      lineTone: s.hasOverduePayment ? 'danger' : null,
      when,
      whenTone: s.status === 'ACTIVE' && s.cancelAtPeriodEnd ? 'warning' : null,
    };
  }

  /** "7 nov"; with the year when it is not within the next months ("12 ene 2028"). */
  private day(iso: string): string {
    const d = parseDate(iso);
    if (!d) return '';
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const days = (d.getTime() - today.getTime()) / 86_400_000;
    const text = `${d.getDate()} ${MON[d.getMonth()]}`;
    return days < 0 || days > 330 ? `${text} ${d.getFullYear()}` : text;
  }
}

/** "2026-03-14" as a local date (no time zone shift). */
function parseDate(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function initials(first: string | null, last: string | null): string {
  const letter = (s: string | null) => Array.from((s ?? '').trim())[0] ?? '';
  return (letter(first) + letter(last)).toUpperCase() || '?';
}
