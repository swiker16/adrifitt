import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { SubscriptionService } from '../../../core/services/subscription.service';
import { PlanService } from '../../../core/services/plan.service';
import { PaymentService } from '../../../core/services/payment.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import {
  BILLING_PERIOD_LABEL,
  BILLING_PERIOD_SUFFIX,
  BILLING_PERIODS,
  BillingPeriod,
  Plan,
  PlanPeriodPrice,
  splitFeature,
} from '../../../shared/models/plan.model';
import { Subscription, SUBSCRIPTION_STATUS_LABEL } from '../../../shared/models/subscription.model';
import {
  BankDetails,
  Payment,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  PaymentMethod,
  PaymentStatus,
} from '../../../shared/models/payment.model';

type LoadState = 'loading' | 'ok' | 'none' | 'error';

@Component({
  selector: 'app-client-subscription',
  imports: [DatePipe, DecimalPipe, ReactiveFormsModule, MatIconModule],
  templateUrl: './client-subscription.html',
  styleUrl: './client-subscription.scss',
})
export class ClientSubscription {
  private readonly subscriptionService = inject(SubscriptionService);
  private readonly planService = inject(PlanService);
  private readonly paymentService = inject(PaymentService);
  private readonly notify = inject(NotifyService);

  readonly statusLabel = SUBSCRIPTION_STATUS_LABEL;
  readonly paymentStatusLabel = PAYMENT_STATUS_LABEL;
  readonly methodLabel = PAYMENT_METHOD_LABEL;
  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;

  // ── Subscription ─────────────────────────────────────────────
  readonly subState = signal<LoadState>('loading');
  readonly sub = signal<Subscription | null>(null);
  readonly subError = signal<string | null>(null);
  readonly history = signal<Subscription[]>([]);
  readonly historyLoaded = signal(false);

  // ── Plans ────────────────────────────────────────────────────
  readonly plans = signal<Plan[]>([]);
  readonly plansLoading = signal(true);
  /** Billing period shown in the plan cards (defaults to the current one). */
  readonly period = signal<BillingPeriod>('MONTHLY');
  readonly periods = computed<BillingPeriod[]>(() => {
    const offered = new Set<BillingPeriod>(['MONTHLY']);
    this.plans().forEach((p) => (p.prices ?? []).forEach((pp) => offered.add(pp.period)));
    return BILLING_PERIODS.filter((b) => offered.has(b));
  });

  // ── Payments ─────────────────────────────────────────────────
  readonly payments = signal<Payment[]>([]);
  readonly paymentsLoading = signal(true);
  readonly paymentsError = signal<string | null>(null);

  readonly pending = computed(() =>
    this.payments()
      .filter((p) => p.status === 'PENDING')
      .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueDate.localeCompare(b.dueDate))
  );
  readonly done = computed(() =>
    this.payments()
      .filter((p) => p.status !== 'PENDING')
      .sort((a, b) => (b.paidAt ?? b.createdAt).localeCompare(a.paidAt ?? a.createdAt))
  );

  readonly canCancel = computed(() => {
    const s = this.sub();
    return !!s && s.status === 'ACTIVE' && !s.cancelAtPeriodEnd;
  });

  // ── Modals ───────────────────────────────────────────────────
  readonly changeTarget = signal<Plan | null>(null);
  readonly changePeriod = signal<BillingPeriod>('MONTHLY');
  readonly changing = signal(false);
  readonly showCancel = signal(false);
  readonly cancelling = signal(false);
  readonly resuming = signal(false);

  /** Payments are made by bank transfer to the trainer's account. */
  readonly bank = signal<BankDetails | null>(null);
  readonly payTarget = signal<Payment | null>(null);
  readonly notifying = signal(false);
  readonly payError = signal<string | null>(null);
  readonly copied = signal<string | null>(null);

  constructor() {
    this.paymentService.bankDetails().subscribe({
      next: (b) => this.bank.set(b),
      error: (err) => this.notify.error(err, 'No se pudieron cargar los datos para hacer la transferencia.'),
    });
    this.loadSubscription();
    this.loadHistory();
    this.loadPayments();
    this.planService.findAll(true).subscribe({
      next: (p) => {
        this.plans.set([...p].sort((a, b) => a.monthlyPrice - b.monthlyPrice));
        this.plansLoading.set(false);
      },
      error: () => this.plansLoading.set(false),
    });
  }

  // ── Loaders ──────────────────────────────────────────────────
  loadSubscription(): void {
    this.subState.set('loading');
    this.subscriptionService.getMine().subscribe({
      next: (s) => {
        this.sub.set(s);
        this.subState.set('ok');
        this.period.set(s.billingPeriod ?? 'MONTHLY');
      },
      error: (err) => {
        this.sub.set(null);
        if (err?.status === 404) {
          this.subState.set('none');
        } else {
          this.subError.set(apiErrorMessage(err, 'No se pudo cargar tu suscripción.'));
          this.subState.set('error');
        }
      },
    });
  }

  loadHistory(): void {
    this.subscriptionService.getMyHistory().subscribe({
      next: (h) => {
        this.history.set(h);
        this.historyLoaded.set(true);
      },
      error: () => this.historyLoaded.set(true),
    });
  }

  loadPayments(): void {
    this.paymentsError.set(null);
    this.paymentService.findMine().subscribe({
      next: (p) => {
        this.payments.set(p);
        this.paymentsLoading.set(false);
      },
      error: (err) => {
        this.paymentsError.set(apiErrorMessage(err, 'No se pudieron cargar tus pagos.'));
        this.paymentsLoading.set(false);
      },
    });
  }

  // ── Plan helpers ─────────────────────────────────────────────
  /** Same plan AND same billing period as the current subscription. */
  isCurrent(plan: Plan, period: BillingPeriod = this.period()): boolean {
    const s = this.sub();
    return !!s && s.planId === plan.id && s.billingPeriod === period;
  }

  isCurrentPlan(plan: Plan): boolean {
    const s = this.sub();
    return !!s && s.planId === plan.id;
  }

  priceFor(plan: Plan, period: BillingPeriod = this.period()): PlanPeriodPrice | null {
    return (plan.prices ?? []).find((pp) => pp.period === period) ?? null;
  }

  featureItems(plan: Plan | null | undefined): { title: string; detail: string }[] {
    return (plan?.features ?? []).map(splitFeature);
  }

  /** Plan price of the current subscription's period (before special conditions). */
  planPriceOf(s: Subscription): number | null {
    return this.priceFor(s.plan, s.billingPeriod)?.price ?? (s.billingPeriod === 'MONTHLY' ? s.plan.monthlyPrice : null);
  }

  statusBadge(s: Subscription): string {
    if (s.cancelAtPeriodEnd) return 'orange';
    return s.status === 'ACTIVE' ? 'green' : s.status === 'PAUSED' ? 'blue' : 'gray';
  }

  paymentBadge(p: Payment): string {
    const map: Record<PaymentStatus, string> = { PENDING: 'orange', PAID: 'green', REFUNDED: 'violet', CANCELLED: 'gray' };
    return p.overdue && p.status === 'PENDING' ? 'red' : map[p.status];
  }

  methodIcon(m: PaymentMethod | null): string {
    return m === 'CARD' ? 'credit_card' : m === 'BIZUM' ? 'smartphone' : m === 'CASH' ? 'payments' : 'receipt';
  }

  // ── Change plan ──────────────────────────────────────────────
  askChange(plan: Plan): void {
    if (this.isCurrent(plan)) return;
    const period = this.priceFor(plan) ? this.period() : 'MONTHLY';
    this.changePeriod.set(period);
    this.changeTarget.set(plan);
  }

  confirmChange(): void {
    const plan = this.changeTarget();
    if (!plan || this.changing() || this.isCurrent(plan, this.changePeriod())) return;
    this.changing.set(true);
    this.subscriptionService.changeMyPlan(plan.id, this.changePeriod()).subscribe({
      next: (s) => {
        this.sub.set(s);
        this.subState.set('ok');
        this.changing.set(false);
        this.changeTarget.set(null);
        this.period.set(s.billingPeriod ?? this.changePeriod());
        this.notify.success(`Ahora estás en el plan ${s.planName} (${BILLING_PERIOD_LABEL[s.billingPeriod ?? this.changePeriod()].toLowerCase()})`);
        this.loadPayments();
        this.loadHistory();
      },
      error: (err) => {
        this.changing.set(false);
        this.notify.error(err, 'No se pudo cambiar de plan.');
      },
    });
  }

  // ── Cancel / resume ──────────────────────────────────────────
  confirmCancel(): void {
    if (this.cancelling()) return;
    this.cancelling.set(true);
    this.subscriptionService.cancelMine().subscribe({
      next: (s) => {
        this.sub.set(s);
        this.cancelling.set(false);
        this.showCancel.set(false);
        this.notify.success('Suscripción cancelada. No habrá más cobros.');
        this.loadHistory();
      },
      error: (err) => {
        this.cancelling.set(false);
        this.notify.error(err, 'No se pudo cancelar la suscripción.');
      },
    });
  }

  resume(): void {
    if (this.resuming()) return;
    this.resuming.set(true);
    this.subscriptionService.resumeMine().subscribe({
      next: (s) => {
        this.sub.set(s);
        this.resuming.set(false);
        this.notify.success('¡Suscripción reactivada!');
        this.loadHistory();
      },
      error: (err) => {
        this.resuming.set(false);
        this.notify.error(err, 'No se pudo reactivar la suscripción.');
      },
    });
  }

  // ── Payments (bank transfer) ─────────────────────────────────
  openPay(p: Payment): void {
    this.payError.set(null);
    this.copied.set(null);
    this.payTarget.set(p);
  }

  closePay(): void {
    if (this.notifying()) return;
    this.payTarget.set(null);
  }

  /** Concept to write in the transfer so the trainer knows who pays what. */
  transferConcept(p: Payment): string {
    const name = p.clientName ?? '';
    return [name, p.concept].filter(Boolean).join(' · ').slice(0, 140);
  }

  copy(value: string, what: string): void {
    const done = () => { this.copied.set(what); setTimeout(() => this.copied.set(null), 2000); };
    const text = what === 'iban' ? value.replace(/\s/g, '') : value;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => this.notify.error('No se ha podido copiar'));
    } else {
      this.notify.error('Tu navegador no permite copiar: selecciónalo y cópialo a mano');
    }
  }

  /** The client says it has made the transfer; the trainer confirms it when it arrives. */
  notifyTransfer(): void {
    const target = this.payTarget();
    if (!target || this.notifying()) return;
    this.notifying.set(true);
    this.payError.set(null);
    this.paymentService.notifyTransfer(target.id).subscribe({
      next: (updated) => {
        this.notifying.set(false);
        this.payments.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
        this.payTarget.set(null);
        this.notify.success('Hemos avisado a tu entrenador. Lo confirmará cuando le llegue la transferencia.');
      },
      error: (err) => {
        this.notifying.set(false);
        this.payError.set(apiErrorMessage(err, 'No se ha podido avisar. Inténtalo de nuevo.'));
      },
    });
  }
}
