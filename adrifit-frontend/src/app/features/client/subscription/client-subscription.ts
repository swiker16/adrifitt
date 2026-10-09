import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, Location, NgTemplateOutlet } from '@angular/common';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Observable } from 'rxjs';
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
import {
  digits,
  formatCardNumber,
  formatExpiry,
  formatPhone,
  luhnValid,
  monthYear,
  parseExpiry,
  PAY_METHOD_ORDER,
  paymentDetail,
  periodRange,
  shortDay,
  spanishMobile,
} from './subscription-utils';

type LoadState = 'loading' | 'ok' | 'none' | 'error';
/** Methods the client can pay with from the app (cash is registered by the trainer). */
type AppMethod = 'BIZUM' | 'CARD' | 'TRANSFER';

/** Rows of the compact history (the phone shows the first 3, wide screens up to 6). */
const HISTORY_ROWS = 6;

function cardNumberValidator(c: AbstractControl): ValidationErrors | null {
  return !c.value || luhnValid(c.value) ? null : { card: true };
}
function expiryValidator(c: AbstractControl): ValidationErrors | null {
  if (!c.value) return null;
  if (!/^\d{2}\/\d{2}$/.test(c.value)) return { format: true };
  return parseExpiry(c.value) ? null : { expired: true };
}
function mobileValidator(c: AbstractControl): ValidationErrors | null {
  return !c.value || spanishMobile(c.value) ? null : { mobile: true };
}

@Component({
  selector: 'app-client-subscription',
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet, ReactiveFormsModule, MatIconModule],
  templateUrl: './client-subscription.html',
  styleUrl: './client-subscription.scss',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ClientSubscription {
  private readonly subscriptionService = inject(SubscriptionService);
  private readonly planService = inject(PlanService);
  private readonly paymentService = inject(PaymentService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** Opened from another screen of the app (Perfil): "back" returns there (otherwise to Perfil). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly statusLabel = SUBSCRIPTION_STATUS_LABEL;
  readonly paymentStatusLabel = PAYMENT_STATUS_LABEL;
  readonly methodLabel = PAYMENT_METHOD_LABEL;
  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;
  readonly shortDay = shortDay;
  readonly monthYear = monthYear;
  readonly periodRange = periodRange;
  readonly paymentDetail = paymentDetail;

  // ── Subscription ─────────────────────────────────────────────
  readonly subState = signal<LoadState>('loading');
  readonly sub = signal<Subscription | null>(null);
  readonly subError = signal<string | null>(null);
  readonly history = signal<Subscription[]>([]);
  readonly historyLoaded = signal(false);

  /** "Cliente desde": the first subscription of the client (changing plan starts a new one). */
  readonly clientSince = computed(() => {
    const dates = [...this.history().map((h) => h.startDate), this.sub()?.startDate].filter((d): d is string => !!d);
    return dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null;
  });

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
  readonly recent = computed(() => this.done().slice(0, HISTORY_ROWS));

  readonly canCancel = computed(() => {
    const s = this.sub();
    return !!s && s.status === 'ACTIVE' && !s.cancelAtPeriodEnd;
  });

  // ── How to pay ───────────────────────────────────────────────
  /** Card and Bizum only when the server has a gateway for them (without one, only transfer). */
  readonly methods = signal<AppMethod[]>(['TRANSFER']);
  readonly gatewayMode = signal<string | null>(null);
  /** Method chosen in each pending payment (by id); the first offered one until the client picks. */
  private readonly chosen = signal<Record<number, AppMethod>>({});

  // ── Sheets ───────────────────────────────────────────────────
  readonly showPlans = signal(false);
  readonly showHistory = signal(false);
  readonly changeTarget = signal<Plan | null>(null);
  /** The confirmation was opened from the plans sheet: "Volver" goes back to it. */
  private changeFromSheet = false;
  readonly changePeriod = signal<BillingPeriod>('MONTHLY');
  readonly changing = signal(false);
  readonly showCancel = signal(false);
  readonly cancelling = signal(false);
  readonly resuming = signal(false);

  /** Pending payment being paid and how (transfer: account details; card and Bizum: their form). */
  readonly payTarget = signal<Payment | null>(null);
  readonly payWith = signal<AppMethod>('TRANSFER');
  readonly bank = signal<BankDetails | null>(null);
  readonly notifying = signal(false);
  readonly paying = signal(false);
  readonly payError = signal<string | null>(null);
  readonly copied = signal<string | null>(null);
  readonly announce = signal('');

  readonly cardForm = new FormGroup({
    holder: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(100)] }),
    number: new FormControl('', { nonNullable: true, validators: [Validators.required, cardNumberValidator] }),
    expiry: new FormControl('', { nonNullable: true, validators: [Validators.required, expiryValidator] }),
    cvc: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(/^\d{3,4}$/)] }),
  });
  readonly bizumForm = new FormGroup({
    phone: new FormControl('', { nonNullable: true, validators: [Validators.required, mobileValidator] }),
  });

  /** Element that opened the sheet on top: focus goes back to it on closing. */
  private opener: HTMLElement | null = null;

  constructor() {
    this.paymentService.bankDetails().subscribe({
      next: (b) => this.bank.set(b),
      error: (err) => this.notify.error(err, 'No se pudieron cargar los datos para hacer la transferencia.'),
    });
    this.paymentService.methods().subscribe({
      next: (m) => {
        this.gatewayMode.set(m.gatewayMode);
        const offered = PAY_METHOD_ORDER.filter((x) => m.methods.includes(x)) as AppMethod[];
        this.methods.set(offered.length ? offered : ['TRANSFER']);
      },
      // Without the list, only bank transfer (the server refuses card and Bizum without a gateway anyway).
      error: () => this.methods.set(['TRANSFER']),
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

  back(): void {
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/profile');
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

  /** Activa · Pausada · Cancelada (also while it runs until the end of the period). */
  statusKind(s: Subscription): 'active' | 'paused' | 'cancelled' {
    if (s.cancelAtPeriodEnd || s.status === 'CANCELLED') return 'cancelled';
    return s.status === 'PAUSED' ? 'paused' : 'active';
  }

  statusBadge(s: Subscription): string {
    if (s.cancelAtPeriodEnd) return 'orange';
    return s.status === 'ACTIVE' ? 'green' : s.status === 'PAUSED' ? 'blue' : 'gray';
  }

  paymentTone(p: Payment): string {
    const map: Record<PaymentStatus, string> = { PENDING: 'pending', PAID: 'paid', REFUNDED: 'refunded', CANCELLED: 'cancelled' };
    return map[p.status];
  }

  methodIcon(m: PaymentMethod | null): string {
    switch (m) {
      case 'CARD': return 'credit_card';
      case 'BIZUM': return 'phone_iphone';
      case 'TRANSFER': return 'account_balance';
      case 'CASH': return 'payments';
      default: return 'receipt_long';
    }
  }

  // ── Choosing how to pay a pending payment ────────────────────
  methodFor(p: Payment): AppMethod {
    const offered = this.methods();
    const picked = this.chosen()[p.id];
    return picked && offered.includes(picked) ? picked : offered[0];
  }

  choose(p: Payment, m: AppMethod): void {
    this.chosen.update((c) => ({ ...c, [p.id]: m }));
  }

  /** Arrow keys move through the methods (radio group). */
  methodKey(event: KeyboardEvent, p: Payment): void {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const list = this.methods();
    const i = list.indexOf(this.methodFor(p));
    let next = i;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = list.length - 1;
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (i + 1) % list.length;
    else next = (i - 1 + list.length) % list.length;
    this.choose(p, list[next]);
    const group = (event.currentTarget as HTMLElement).closest('[role="radiogroup"]');
    setTimeout(() => group?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus());
  }

  payLabel(p: Payment): string {
    const amount = this.money(p.amount);
    switch (this.methodFor(p)) {
      case 'BIZUM': return `Pagar ${amount} con Bizum`;
      case 'CARD': return `Pagar ${amount} con tarjeta`;
      default: return `Pagar ${amount} por transferencia`;
    }
  }

  private money(n: number): string {
    return `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  }

  // ── Sheets: open / close / focus ─────────────────────────────
  private remember(): void {
    const active = document.activeElement;
    this.opener = active instanceof HTMLElement && active !== document.body ? active : null;
  }

  /** Focus the first field of the sheet on top (or its close button). */
  private focusSheet(selector = '[data-autofocus]'): void {
    afterNextRender(() => {
      const modals = this.host.nativeElement.querySelectorAll<HTMLElement>('.modal');
      const top = modals[modals.length - 1];
      (top?.querySelector<HTMLElement>(selector) ?? top?.querySelector<HTMLElement>('.modal-close'))?.focus();
    }, { injector: this.injector });
  }

  private restoreFocus(): void {
    const el = this.opener;
    this.opener = null;
    if (el?.isConnected) setTimeout(() => el.focus());
  }

  openPlans(): void {
    if (this.sub()?.status === 'PAUSED') return;
    this.remember();
    this.period.set(this.sub()?.billingPeriod ?? this.period());
    this.showPlans.set(true);
    this.focusSheet('.period-seg button.active');
  }

  closePlans(): void {
    this.showPlans.set(false);
    this.restoreFocus();
  }

  openHistory(): void {
    this.remember();
    this.showHistory.set(true);
    this.focusSheet();
  }

  closeHistory(): void {
    this.showHistory.set(false);
    this.restoreFocus();
  }

  openCancel(): void {
    this.remember();
    this.showCancel.set(true);
    this.focusSheet();
  }

  closeCancel(): void {
    if (this.cancelling()) return;
    this.showCancel.set(false);
    this.restoreFocus();
  }

  onEscape(): void {
    if (this.changeTarget()) this.closeChange();
    else if (this.showCancel()) this.closeCancel();
    else if (this.payTarget()) this.closePay();
    else if (this.showPlans()) this.closePlans();
    else if (this.showHistory()) this.closeHistory();
  }

  // ── Change plan ──────────────────────────────────────────────
  askChange(plan: Plan): void {
    if (this.isCurrent(plan)) return;
    const period = this.priceFor(plan) ? this.period() : 'MONTHLY';
    this.changePeriod.set(period);
    this.changeFromSheet = this.showPlans();
    if (this.changeFromSheet) this.showPlans.set(false);
    else this.remember();
    this.changeTarget.set(plan);
    this.focusSheet('.period-opt.active');
  }

  /** "Volver": back to the plans sheet when the confirmation came from it. */
  closeChange(): void {
    if (this.changing()) return;
    this.changeTarget.set(null);
    if (this.changeFromSheet) {
      this.changeFromSheet = false;
      this.showPlans.set(true);
      this.focusSheet('.period-seg button.active');
    } else {
      this.restoreFocus();
    }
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
        this.changeFromSheet = false;
        this.restoreFocus();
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
        this.restoreFocus();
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

  // ── Paying ───────────────────────────────────────────────────
  /** Transfer already notified: only the account details again. Otherwise, the chosen method. */
  openPay(p: Payment, method: AppMethod = p.transferNotifiedAt ? 'TRANSFER' : this.methodFor(p)): void {
    this.remember();
    this.payError.set(null);
    this.copied.set(null);
    this.payWith.set(method);
    if (method === 'CARD') this.cardForm.reset();
    if (method === 'BIZUM') this.bizumForm.reset();
    this.payTarget.set(p);
    this.focusSheet(method === 'TRANSFER' ? '[data-autofocus]' : 'input');
  }

  closePay(): void {
    if (this.notifying() || this.paying()) return;
    this.payTarget.set(null);
    this.restoreFocus();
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
        this.replace(updated);
        this.payTarget.set(null);
        this.restoreFocus();
        this.notify.success('Hemos avisado a tu entrenador. Lo confirmará cuando le llegue la transferencia.');
      },
      error: (err) => {
        this.notifying.set(false);
        this.payError.set(apiErrorMessage(err, 'No se ha podido avisar. Inténtalo de nuevo.'));
      },
    });
  }

  // Formatting while typing (the caret stays at the end, where people type card data).
  onCardNumber(): void { this.reformat(this.cardForm.controls.number, formatCardNumber); }
  onExpiry(): void { this.reformat(this.cardForm.controls.expiry, formatExpiry); }
  onCvc(): void { this.reformat(this.cardForm.controls.cvc, (v) => digits(v, 4)); }
  onPhone(): void { this.reformat(this.bizumForm.controls.phone, formatPhone); }

  private reformat(control: FormControl<string>, fn: (v: string) => string): void {
    const next = fn(control.value);
    if (next !== control.value) control.setValue(next);
  }

  /** Error text of a field once touched (or after trying to pay). */
  cardError(field: 'holder' | 'number' | 'expiry' | 'cvc'): string | null {
    const c = this.cardForm.controls[field];
    if (!c.touched || c.valid) return null;
    if (c.hasError('required')) {
      return { holder: 'Escribe el nombre que aparece en la tarjeta', number: 'Escribe el número de la tarjeta', expiry: 'Escribe la caducidad', cvc: 'Escribe el CVC' }[field];
    }
    switch (field) {
      case 'number': return 'El número de tarjeta no es válido';
      case 'expiry': return c.hasError('expired') ? 'La tarjeta está caducada o la fecha no existe' : 'Escríbela como MM/AA';
      case 'cvc': return 'Son los 3 o 4 números del dorso';
      default: return 'Máximo 100 caracteres';
    }
  }

  phoneError(): string | null {
    const c = this.bizumForm.controls.phone;
    if (!c.touched || c.valid) return null;
    return c.hasError('required') ? 'Escribe tu móvil' : 'Escribe un móvil español (empieza por 6 o 7)';
  }

  payCard(): void {
    const target = this.payTarget();
    if (!target || this.paying()) return;
    if (this.cardForm.invalid) {
      this.cardForm.markAllAsTouched();
      this.focusInvalid();
      return;
    }
    const v = this.cardForm.getRawValue();
    const exp = parseExpiry(v.expiry)!;
    this.charge(
      this.paymentService.payWithCard(target.id, {
        cardNumber: digits(v.number), expMonth: exp.month, expYear: exp.year, cvc: v.cvc, holderName: v.holder.trim(),
      }),
      'con tarjeta',
    );
  }

  payBizum(): void {
    const target = this.payTarget();
    if (!target || this.paying()) return;
    if (this.bizumForm.invalid) {
      this.bizumForm.markAllAsTouched();
      this.focusInvalid();
      return;
    }
    this.charge(this.paymentService.payWithBizum(target.id, { phone: spanishMobile(this.bizumForm.controls.phone.value)! }), 'con Bizum');
  }

  private charge(request: Observable<Payment>, how: string): void {
    this.paying.set(true);
    this.payError.set(null);
    request.subscribe({
      next: (updated) => {
        this.paying.set(false);
        this.replace(updated);
        this.payTarget.set(null);
        this.opener = null;
        const msg = `Pago de ${this.money(updated.amount)} ${how} completado`;
        this.announce.set(msg);
        this.notify.success(msg);
        setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('#historial')?.focus());
      },
      error: (err) => {
        this.paying.set(false);
        this.payError.set(apiErrorMessage(err, 'No se ha podido hacer el pago. Inténtalo de nuevo.'));
        this.focusSheet('.pay-err');
        // A refused charge counts as an attempt on the server: keep the list in step.
        if (err?.status === 402) this.loadPayments();
      },
    });
  }

  private focusInvalid(): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.modal input.ng-invalid')?.focus());
  }

  private replace(updated: Payment): void {
    this.payments.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
  }
}
