import { Component, DestroyRef, LOCALE_ID, computed, inject, signal } from '@angular/core';
import { DecimalPipe, formatNumber } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { DashboardService } from '../../../core/services/dashboard.service';
import { BarChart, BarPoint } from '../../../shared/components/bar-chart';
import { BusinessOverview, MethodAmount } from '../../../shared/models/business.model';
import { PAYMENT_METHOD_LABEL } from '../../../shared/models/payment.model';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Stable colour of each plan, by MRR order. */
const PLAN_COLORS = ['var(--brand)', 'var(--violet)', 'var(--info)', 'var(--success)', 'var(--warning)', 'var(--danger)'];

/** Light fill of the revenue bars; the current month uses the brand gradient. */
const REVENUE_FILL = 'color-mix(in srgb, var(--brand) 30%, var(--surface))';

type Part = { text: string; bold: boolean };

@Component({
  selector: 'app-trainer-business',
  imports: [MatIconModule, DecimalPipe, RouterLink, BarChart],
  templateUrl: './trainer-business.html',
  styleUrl: './trainer-business.scss',
})
export class TrainerBusiness {
  private readonly dashboardService = inject(DashboardService);
  private readonly locale = inject(LOCALE_ID);

  readonly methodLabel = PAYMENT_METHOD_LABEL;
  readonly revenueFill = REVENUE_FILL;

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly data = signal<BusinessOverview | null>(null);

  /** When the data on screen was loaded, for "Actualizado hace 2 min". */
  private readonly loadedAt = signal<number | null>(null);
  private readonly now = signal(Date.now());

  readonly updatedText = computed(() => {
    const at = this.loadedAt();
    if (at === null) return '';
    const mins = Math.floor((this.now() - at) / 60_000);
    if (mins < 1) return 'Actualizado ahora mismo';
    if (mins < 60) return `Actualizado hace ${mins} min`;
    return `Actualizado hace ${Math.floor(mins / 60)} h`;
  });

  /** Current month as the server sees it (last month of the series). */
  private readonly month = computed(() => {
    const last = this.data()?.revenueByMonth.at(-1)?.month;
    if (last) {
      const [y, m] = last.split('-').map(Number);
      if (y && m) return { y, m };
    }
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() + 1 };
  });

  readonly kicker = computed(() => `Negocio · ${MONTHS[this.month().m - 1]} ${this.month().y}`);
  readonly prevMonthName = computed(() => MONTHS[(this.month().m + 10) % 12]);

  /** "Llevas cobrado el 85 % del mes. Faltan 370 € de 4 clientes, 85 € ya vencidos." */
  readonly headline = computed<Part[]>(() => {
    const d = this.data();
    if (!d) return [{ text: 'Ingresos, suscripciones y evolución de tu cartera de clientes', bold: false }];
    let s = '';
    if (d.monthlyRecurringRevenue > 0) {
      const pct = Math.round((d.revenueThisMonth / d.monthlyRecurringRevenue) * 100);
      s = pct >= 100
        ? `Este mes ya has cobrado **todo tu MRR** (${pct} %).`
        : `Llevas cobrado el **${pct} % del mes**.`;
    } else if (d.revenueThisMonth > 0) {
      s = `Este mes llevas cobrados **${this.money(d.revenueThisMonth)}**.`;
    }
    if (d.pendingAmount > 0) {
      const n = d.pendingClients;
      s += ` Faltan ${this.money(d.pendingAmount)}` + (n > 0 ? ` de ${n} ${n === 1 ? 'cliente' : 'clientes'}` : '');
      s += d.overdueAmount > 0 ? `, ${this.money(d.overdueAmount)} ya vencidos.` : '.';
    } else {
      s += ' No queda nada pendiente de cobro.';
    }
    return boldParts(s.trim());
  });

  /** % change of this month's revenue vs last month (null when last month had no revenue). */
  readonly monthDelta = computed<number | null>(() => {
    const d = this.data();
    if (!d || !d.revenueLastMonth) return null;
    return ((d.revenueThisMonth - d.revenueLastMonth) / d.revenueLastMonth) * 100;
  });

  readonly overdueLabel = computed(() => {
    const d = this.data();
    if (!d || d.overdueAmount <= 0) return 'Vencido';
    if (d.overdueClients === 1 && d.overdueClientName) return `Vencido · ${d.overdueClientName}`;
    return d.overdueClients > 1 ? `Vencido · ${d.overdueClients} clientes` : 'Vencido';
  });

  readonly revenuePoints = computed<BarPoint[]>(() => {
    const d = this.data();
    const months = d?.revenueByMonth ?? [];
    // With nothing collected yet the chart shows its empty text (also when something is pending).
    const anyRevenue = months.some((m) => m.amount > 0);
    const { y } = this.month();
    return months.map((m, i) => {
      const cur = i === months.length - 1;
      const name = this.monthName(m.month, y);
      const pays = `${m.payments} ${m.payments === 1 ? 'pago' : 'pagos'}`;
      const pending = cur && anyRevenue ? d!.pendingAmount : 0;
      return {
        label: this.monthShort(m.month),
        short: this.monthShort(m.month).charAt(0),
        value: m.amount,
        extra: pending > 0 ? pending : undefined,
        tip: [
          `${name} · **${this.money(m.amount)}** cobrados`,
          cur && pending > 0 ? `+${this.money(pending)} pendientes · ${pays}` : pays,
        ],
      };
    });
  });

  readonly clientPoints = computed<BarPoint[]>(() => {
    const d = this.data();
    const { y } = this.month();
    const gone = new Map((d?.cancellationsByMonth ?? []).map((m) => [m.month, m.count]));
    return (d?.newClientsByMonth ?? []).map((m) => {
      const out = gone.get(m.month) ?? 0;
      return {
        label: this.monthShort(m.month),
        short: this.monthShort(m.month).charAt(0),
        value: m.count,
        value2: out,
        tip: [
          `${this.monthName(m.month, y)} · **${m.count} ${m.count === 1 ? 'alta' : 'altas'}**`,
          `${out} ${out === 1 ? 'baja' : 'bajas'}`,
        ],
      };
    });
  });

  /** New clients minus cancellations in the 12 months. */
  readonly netClients = computed(() => {
    const d = this.data();
    if (!d) return 0;
    const sum = (list: { count: number }[] = []) => list.reduce((acc, m) => acc + m.count, 0);
    return sum(d.newClientsByMonth) - sum(d.cancellationsByMonth);
  });

  readonly plans = computed(() => {
    const d = this.data();
    if (!d) return [];
    const total = d.plans.reduce((acc, p) => acc + p.mrr, 0);
    return [...d.plans]
      .sort((a, b) => b.mrr - a.mrr)
      .map((p, i) => ({ ...p, share: total > 0 ? (p.mrr / total) * 100 : 0, color: PLAN_COLORS[i % PLAN_COLORS.length] }));
  });

  readonly methods = computed<(MethodAmount & { share: number })[]>(() => {
    const d = this.data();
    // Bank transfer is the main method (the only online one without a payment gateway); card and
    // Bizum only appear when something was paid that way.
    const order: MethodAmount['method'][] = ['TRANSFER', 'CARD', 'BIZUM', 'CASH'];
    const list = order
      .map((m) => d?.revenueByMethod.find((x) => x.method === m) ?? { method: m, amount: 0, payments: 0 })
      .filter((m) => m.amount > 0 || m.method === 'TRANSFER' || m.method === 'CASH');
    const total = list.reduce((acc, m) => acc + m.amount, 0);
    return list.map((m) => ({ ...m, share: total > 0 ? (m.amount / total) * 100 : 0 }));
  });

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.dashboardService.getBusinessOverview().subscribe({
      next: (d) => {
        this.data.set(d);
        this.loadedAt.set(Date.now());
        this.now.set(Date.now());
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  /** "1.735 €", or with cents when there are any ("85,50 €"); never split from its €. */
  money(n: number): string {
    return formatNumber(n, this.locale, Number.isInteger(n) ? '1.0-0' : '1.2-2') + '\u00a0€';
  }

  methodIcon(m: MethodAmount['method']): string {
    return { TRANSFER: 'account_balance', CARD: 'credit_card', BIZUM: 'smartphone', CASH: 'payments' }[m];
  }

  abs(n: number): number {
    return Math.abs(n);
  }

  private monthShort(yyyyMM: string): string {
    const m = Number(yyyyMM?.split('-')[1]);
    return MONTHS[m - 1]?.slice(0, 3) ?? yyyyMM;
  }

  /** "Octubre", or "Noviembre 2025" for a month of another year. */
  private monthName(yyyyMM: string, currentYear: number): string {
    const [y, m] = (yyyyMM ?? '').split('-').map(Number);
    const name = MONTHS[m - 1] ?? yyyyMM;
    const cap = name.charAt(0).toUpperCase() + name.slice(1);
    return y && y !== currentYear ? `${cap} ${y}` : cap;
  }
}

function boldParts(line: string): Part[] {
  return line.split('**').map((text, i) => ({ text, bold: i % 2 === 1 })).filter((p) => p.text);
}
