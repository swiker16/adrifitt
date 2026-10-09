import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {
  BILLING_PERIOD_LABEL,
  BILLING_PERIOD_SUFFIX,
  BillingPeriod,
  Plan,
  PlanPeriodPrice,
  splitFeature,
} from '../models/plan.model';

/**
 * A plan as the client sees it in "Suscripción y pagos" when choosing or changing plan: price of the
 * chosen period, its monthly equivalent and saving, description and what it includes. The action
 * (button) is projected by the page. Same look as `.plan-card` of client-subscription, so the
 * trainer's preview ("Ver como cliente", screens 32 and 33) shows exactly that.
 */
@Component({
  selector: 'app-plan-card',
  imports: [DecimalPipe, MatIconModule],
  template: `
    <article class="plan-card" [class.current]="highlight()" [class.has-flag]="!!flag()">
      @if (flag()) { <span class="plan-flag">{{ flag() }}</span> }
      <h3>{{ plan().name }}</h3>
      @if (price(); as pp) {
        <div class="plan-price">{{ pp.price | number: '1.0-2' }} €<span>{{ suffix[pp.period] }}</span></div>
        <div class="plan-eq">
          @if (pp.months > 1) {
            <span>equivale a <strong>{{ pp.monthlyEquivalent | number: '1.0-2' }} €/mes</strong></span>
            @if (pp.savingPercent > 0) { <span class="save-pill">Ahorra {{ pp.savingPercent | number: '1.0-0' }} %</span> }
          } @else {
            <span>Pago mes a mes</span>
          }
        </div>
      } @else {
        <div class="plan-price">{{ plan().monthlyPrice | number: '1.0-2' }} €<span>/mes</span></div>
        <div class="plan-eq"><span>Sin pago {{ label[period()].toLowerCase() }} en este plan</span></div>
      }
      @if (plan().description) { <p class="plan-desc">{{ plan().description }}</p> }
      @if (features().length) {
        <ul>
          @for (f of features(); track $index) {
            <li [title]="f.detail"><mat-icon aria-hidden="true">check</mat-icon> {{ f.title }}</li>
          }
        </ul>
      } @else {
        <div class="grow"></div>
      }
      <ng-content />
    </article>
  `,
  styles: `
    :host { display: flex; min-width: 0; }
    .plan-card {
      position: relative; flex: 1; min-width: 0; background: var(--surface); border: 1px solid var(--border);
      border-radius: var(--radius); padding: 24px; display: flex; flex-direction: column; gap: 12px; box-shadow: var(--shadow-sm);
      h3 { font-size: 1.05rem; font-weight: 700; overflow-wrap: anywhere; }
      ul {
        list-style: none; margin: 4px 0 8px; padding: 14px 0 0; display: flex; flex-direction: column; gap: 9px; flex: 1;
        border-top: 1px solid var(--ink-100);
      }
      li { display: flex; align-items: flex-start; gap: 8px; font-size: 0.87rem; }
      li mat-icon {
        font-size: 14px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; flex-shrink: 0;
        background: var(--success-bg); color: var(--success);
      }
    }
    .plan-card.has-flag h3 { padding-right: 84px; }
    .plan-card.current { border-color: var(--brand); box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand) 10%, transparent), var(--shadow-sm); }
    .plan-flag {
      position: absolute; top: 18px; right: 18px; background: var(--brand-50); color: var(--brand-fg);
      font-size: 0.72rem; font-weight: 700; padding: 4px 10px; border-radius: 999px;
    }
    .plan-price {
      font-family: 'Sora', sans-serif; font-weight: 700; font-size: 2rem; letter-spacing: -0.04em; line-height: 1.1;
      span { font-family: 'Inter', sans-serif; font-size: 0.85rem; color: var(--text-muted); font-weight: 500; letter-spacing: 0; }
    }
    .plan-eq {
      display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; margin-top: -4px; font-size: 0.82rem; color: var(--text-muted);
      strong { color: var(--text); }
    }
    .save-pill {
      display: inline-flex; padding: 2px 8px; border-radius: 999px; background: var(--success-bg); color: var(--success-fg);
      font-weight: 700; font-size: 0.74rem;
    }
    .plan-desc { margin: 0; color: var(--text-muted); font-size: 0.86rem; line-height: 1.5; }
    .grow { flex: 1; }
  `,
})
export class PlanCard {
  readonly plan = input.required<Plan>();
  /** Billing period chosen above the cards. */
  readonly period = input<BillingPeriod>('MONTHLY');
  /** Orange border (e.g. the client's current plan). */
  readonly highlight = input(false);
  /** Small label at the top right ("Tu plan"). */
  readonly flag = input<string | null>(null);

  readonly label = BILLING_PERIOD_LABEL;
  readonly suffix = BILLING_PERIOD_SUFFIX;

  readonly price = computed<PlanPeriodPrice | null>(
    () => (this.plan().prices ?? []).find((pp) => pp.period === this.period()) ?? null,
  );
  readonly features = computed(() => (this.plan().features ?? []).map(splitFeature));
}
