import { Component, ElementRef, inject } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Observable } from 'rxjs';
import { SubscriptionService } from '../../../../core/services/subscription.service';
import { PaymentService } from '../../../../core/services/payment.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { BILLING_PERIOD_MONTHS } from '../../../../shared/models/plan.model';
import { SUBSCRIPTION_STATUS_LABEL, Subscription, SubscriptionStatus } from '../../../../shared/models/subscription.model';
import { PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL, Payment, PaymentStatus } from '../../../../shared/models/payment.model';
import { PlanPricingPicker } from '../plan-pricing-picker';
import { ClientDetailStore } from './client-detail.store';
import { revealOnRequest } from './reveal';
import { A11yModule } from '@angular/cdk/a11y';
import { ConfirmService } from '../../../../core/services/confirm.service';

/** "Pagos" tab of the client's file: plan and subscription, and the client's payments. */
@Component({
  selector: 'app-client-payments-tab',
  imports: [DatePipe, DecimalPipe, RouterLink, FormsModule, MatIconModule, A11yModule, PlanPricingPicker],
  templateUrl: './payments-tab.html',
  styleUrl: './payments-tab.scss',
})
export class PaymentsTab {
  readonly s = inject(ClientDetailStore);
  private readonly confirmer = inject(ConfirmService);
  private readonly subscriptionService = inject(SubscriptionService);
  private readonly paymentService = inject(PaymentService);
  private readonly notify = inject(NotifyService);

  readonly paymentStatusLabel = PAYMENT_STATUS_LABEL;
  readonly paymentMethodLabel = PAYMENT_METHOD_LABEL;

  constructor() {
    revealOnRequest(inject(ElementRef));
  }

  // ── Change plan ───────────────────────────────────────────────────────

  closeAssignPlan(): void {
    if (this.s.savingPlan()) return;
    this.s.showAssignPlan.set(false);
  }

  assignPlan(): void {
    const s = this.s;
    s.assignSubmitted.set(true);
    const planId = Number(s.selectedPlanId());
    if (!planId) return;
    const special = s.assignSpecial();
    const custom = s.assignCustomPrice();
    if (special && (custom === null || !Number.isFinite(custom) || custom < 0)) return;
    s.savingPlan.set(true);
    this.subscriptionService.assignPlan(s.clientId(), {
      planId,
      billingPeriod: s.assignPeriod(),
      customPrice: special ? custom : null,
      customPriceNote: special ? s.assignNote().trim() || null : null,
    }).subscribe({
      next: (sub) => {
        s.subscription.set(sub);
        s.savingPlan.set(false);
        this.notify.success('Plan asignado correctamente.');
        s.showAssignPlan.set(false);
        s.loadSubscription();
        s.loadPayments();
      },
      error: (err) => {
        s.savingPlan.set(false);
        this.notify.error(err, 'No se pudo asignar el plan.');
      },
    });
  }

  // ── Special price ─────────────────────────────────────────────────────

  /** Plan price for the subscription's billing period (before special conditions). */
  planPriceOf(sub: Subscription): number | null {
    const pp = (sub.plan?.prices ?? []).find((x) => x.period === sub.billingPeriod);
    if (pp) return pp.price;
    return sub.billingPeriod === 'MONTHLY' ? sub.plan?.monthlyPrice ?? null : null;
  }

  pricingMonthly(): number | null {
    const sub = this.s.subscription();
    const p = this.s.pricingPrice();
    if (!sub || p === null) return null;
    return p / BILLING_PERIOD_MONTHS[sub.billingPeriod];
  }

  openPricing(): void {
    const sub = this.s.subscription();
    if (!sub) return;
    this.s.pricingPrice.set(sub.customPrice);
    this.s.pricingNote.set(sub.customPriceNote ?? '');
    this.s.pricingOpen.set(true);
  }

  closePricing(): void {
    if (this.s.savingPricing()) return;
    this.s.pricingOpen.set(false);
  }

  onPricingInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.s.pricingPrice.set(raw === '' ? null : Number(raw));
  }

  /** remove = true drops the special conditions (back to the plan price). */
  savePricing(remove = false): void {
    const s = this.s;
    const sub = s.subscription();
    if (!sub || s.savingPricing()) return;
    const price = remove ? null : s.pricingPrice();
    if (!remove && (price === null || !Number.isFinite(price) || price < 0)) return;
    s.savingPricing.set(true);
    this.subscriptionService.updatePricing(s.clientId(), {
      customPrice: price,
      customPriceNote: remove ? null : s.pricingNote().trim() || null,
    }).subscribe({
      next: (updated) => {
        s.subscription.set(updated);
        s.savingPricing.set(false);
        s.pricingOpen.set(false);
        this.notify.success(remove ? 'Precio especial eliminado.' : 'Precio especial guardado.');
        s.loadSubscription();
        s.loadPayments();
      },
      error: (err) => {
        s.savingPricing.set(false);
        this.notify.error(err, 'No se pudo actualizar el precio.');
      },
    });
  }

  // ── Subscription status ───────────────────────────────────────────────

  async changeSubscriptionStatus(status: SubscriptionStatus): Promise<void> {
    const messages: Record<SubscriptionStatus, string> = {
      PAUSED: '¿Pausar la suscripción de este cliente? No se generarán cobros mientras esté pausada.',
      ACTIVE: '¿Reactivar la suscripción de este cliente?',
      CANCELLED: '¿Cancelar la suscripción de este cliente? Su plan actual dejará de estar activo.',
    };
    if (!await this.confirmer.ask(messages[status])) return;
    const s = this.s;
    s.updatingStatus.set(true);
    this.subscriptionService.updateStatus(s.clientId(), status).subscribe({
      next: (sub) => {
        s.updatingStatus.set(false);
        s.subscription.set(sub.status === 'CANCELLED' ? null : sub);
        this.notify.success(`Suscripción ${SUBSCRIPTION_STATUS_LABEL[sub.status].toLowerCase()}.`);
        s.loadSubscription();
      },
      error: (err) => {
        s.updatingStatus.set(false);
        this.notify.error(err, 'No se pudo cambiar el estado de la suscripción.');
      },
    });
  }

  // ── Payments ──────────────────────────────────────────────────────────

  paymentTone(status: PaymentStatus, overdue: boolean): string {
    if (status === 'PENDING') return overdue ? 'danger' : 'warning';
    if (status === 'PAID') return 'success';
    if (status === 'REFUNDED') return 'violet';
    return 'muted';
  }

  subTone(status: SubscriptionStatus): string {
    return status === 'ACTIVE' ? 'success' : status === 'PAUSED' ? 'warning' : 'muted';
  }

  async markCash(p: Payment): Promise<void> {
    if (!await this.confirmer.ask(`¿Registrar el cobro en efectivo de ${p.amount.toFixed(2)} € (${p.concept})?`)) return;
    this.runPaymentAction(p, this.paymentService.markCashPaid(p.id), 'Cobro en efectivo registrado.');
  }

  async cancelPayment(p: Payment): Promise<void> {
    if (!await this.confirmer.ask(`¿Anular el cobro "${p.concept}"?`)) return;
    this.runPaymentAction(p, this.paymentService.cancel(p.id), 'Cobro anulado.');
  }

  async refundPayment(p: Payment): Promise<void> {
    if (!await this.confirmer.ask(`¿Devolver ${p.amount.toFixed(2)} € al cliente? (modo prueba, no se mueve dinero real)`)) return;
    this.runPaymentAction(p, this.paymentService.refund(p.id), 'Pago devuelto.');
  }

  private runPaymentAction(p: Payment, req: Observable<Payment>, ok: string): void {
    this.s.paymentBusyId.set(p.id);
    req.subscribe({
      next: (updated) => {
        this.s.paymentBusyId.set(null);
        this.s.payments.update((list) => list.map((x) => (x.id === updated.id ? updated : x)));
        this.notify.success(ok);
      },
      error: (err) => {
        this.s.paymentBusyId.set(null);
        this.notify.error(err, 'No se pudo completar la operación.');
      },
    });
  }
}
