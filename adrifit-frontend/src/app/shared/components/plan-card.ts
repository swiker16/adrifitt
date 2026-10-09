import { Component, computed, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import {
  BILLING_PERIOD_LABEL,
  BILLING_PERIOD_SUFFIX,
  BillingPeriod,
  PLAN_FUNCTIONS,
  Plan,
  PlanPeriodPrice,
  planIcon,
  splitFeature,
} from '../models/plan.model';

/**
 * A plan as the client sees it in "Suscripción y pagos" when choosing or changing plan: name and review
 * frequency, description, price of the chosen period with its monthly equivalent and saving, what it
 * includes and the app functions it unlocks. The page projects the action (button) at the bottom and,
 * optionally, a period selector (`[planCardPeriods]`) above the price. Shared by the trainer's previews
 * ("Ver como cliente" in screen 32, live preview of the plan editor in screen 33) so they can't drift
 * from what the client sees.
 */
@Component({
  selector: 'app-plan-card',
  imports: [DecimalPipe, MatIconModule],
  template: `
    <article class="plan-card" [class.current]="highlight()" [class.has-flag]="!!flag()">
      @if (flag()) { <span class="plan-flag">{{ flag() }}</span> }
      <div class="pc-head">
        <span class="pc-tile" aria-hidden="true"><mat-icon>{{ icon() }}</mat-icon></span>
        <div class="pc-name">
          <h3>{{ plan().name }}</h3>
          <span class="pc-review">{{ review() }}</span>
        </div>
      </div>
      @if (plan().description) { <p class="plan-desc">{{ plan().description }}</p> }
      <ng-content select="[planCardPeriods]" />
      <div class="pc-price">
        @if (price(); as pp) {
          <div class="plan-price">{{ pp.price | number: '1.0-2' }} €<span>{{ suffix[pp.period] }}</span></div>
          <div class="plan-eq">
            @if (pp.months > 1) {
              <span>equivale a <strong>{{ pp.monthlyEquivalent | number: '1.0-2' }} €/mes</strong></span>
              @if (pp.savingPercent > 0) { <span class="save-pill">Ahorras {{ pp.savingPercent | number: '1.0-0' }} %</span> }
            } @else {
              <span>Pago mes a mes</span>
            }
          </div>
        } @else {
          <div class="plan-price">{{ plan().monthlyPrice | number: '1.0-2' }} €<span>/mes</span></div>
          <div class="plan-eq"><span>Sin pago {{ label[period()].toLowerCase() }} en este plan</span></div>
        }
      </div>
      @if (features().length) {
        <ul class="pc-list">
          @for (f of features(); track $index) {
            <li>
              <mat-icon aria-hidden="true">check_circle</mat-icon>
              <span>@if (f.detail) {<b>{{ f.title }}</b><span class="d"> · {{ f.detail }}</span>} @else { {{ f.title }} }</span>
            </li>
          }
        </ul>
      }
      <div class="pc-end">
        @if (functions().length) {
          <ul class="pc-inc" aria-label="Incluye en la app">
            @for (fn of functions(); track fn.key) {
              <li><mat-icon aria-hidden="true">{{ fn.icon }}</mat-icon>{{ fn.short }}</li>
            }
          </ul>
        }
        <ng-content />
      </div>
    </article>
  `,
  styles: `
    :host { display: flex; min-width: 0; }
    .plan-card {
      position: relative; flex: 1; min-width: 0; background: var(--surface); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 14px;
      display: flex; flex-direction: column; box-shadow: var(--shadow-md);
    }
    .plan-card.current { border-color: var(--brand); box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand) 10%, transparent), var(--shadow-sm); }
    .plan-card.has-flag .pc-head { padding-right: 76px; }
    .plan-flag {
      position: absolute; top: 14px; right: 14px; background: var(--brand-50); color: var(--brand-fg);
      font-size: 0.72rem; font-weight: 700; padding: 4px 10px; border-radius: 999px;
    }

    .pc-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .pc-tile {
      width: 38px; height: 38px; border-radius: 12px; flex: none; display: grid; place-items: center;
      background: var(--brand-gradient); color: var(--on-dark-1);
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
    }
    .pc-name { min-width: 0; }
    h3 { font-family: 'Sora', sans-serif; font-size: 17px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.25; overflow-wrap: anywhere; }
    .pc-review { display: block; font-size: 11.5px; color: var(--text-subtle); line-height: 1.35; }
    .plan-desc { margin: 9px 0 0; color: var(--text-muted); font-size: 12.5px; line-height: 1.4; overflow-wrap: anywhere; }

    .pc-price { margin-top: 12px; }
    .plan-price {
      font-family: 'Sora', sans-serif; font-weight: 700; font-size: 30px; letter-spacing: -0.03em; line-height: 1.1;
      span { font-family: 'Inter', sans-serif; font-size: 13px; color: var(--text-muted); font-weight: 500; letter-spacing: 0; margin-left: 4px; }
    }
    .plan-eq {
      display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; margin-top: 2px; font-size: 12px; color: var(--text-muted);
      strong { color: var(--text); }
    }
    .save-pill {
      display: inline-flex; padding: 1px 7px; border-radius: 999px; background: var(--success-bg); color: var(--success-fg);
      font-weight: 700; font-size: 11px; line-height: 1.5;
    }

    .pc-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 7px; }
    .pc-list li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; font-size: 12.5px; line-height: 1.35; overflow-wrap: anywhere; }
    .pc-list mat-icon { font-size: 17px; width: 17px; height: 17px; color: var(--success); }
    .pc-list b { font-weight: 600; }
    .pc-list .d { color: var(--text-muted); }

    .pc-end { margin-top: auto; padding-top: 10px; display: flex; flex-direction: column; gap: 12px; }
    .pc-inc { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 5px; }
    .pc-inc li {
      display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 999px;
      background: var(--brand-50); color: var(--brand-fg); font-size: 11px; font-weight: 600; line-height: 1.4;
      mat-icon { font-size: 13px; width: 13px; height: 13px; }
    }
  `,
})
export class PlanCard {
  readonly plan = input.required<Plan>();
  /** Billing period chosen above the cards (or in the projected selector). */
  readonly period = input<BillingPeriod>('MONTHLY');
  /** Orange border (e.g. the client's current plan). */
  readonly highlight = input(false);
  /** Small label at the top right ("Tu plan"). */
  readonly flag = input<string | null>(null);

  readonly label = BILLING_PERIOD_LABEL;
  readonly suffix = BILLING_PERIOD_SUFFIX;

  readonly icon = computed(() => planIcon({ name: this.plan().name, active: true }));
  readonly review = computed(() => {
    const n = this.plan().reviewFrequencyDays;
    return n === 1 ? 'Revisión cada día' : `Revisión cada ${n} días`;
  });
  readonly price = computed<PlanPeriodPrice | null>(
    () => (this.plan().prices ?? []).find((pp) => pp.period === this.period()) ?? null,
  );
  readonly features = computed(() => (this.plan().features ?? []).map(splitFeature));
  readonly functions = computed(() => PLAN_FUNCTIONS.filter((f) => this.plan()[f.key]));
}
