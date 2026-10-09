import { apiErrorMessage } from '../../../shared/utils/download';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  LOCALE_ID,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { autosaveForm, draftAge, drafts } from '../../../shared/utils/drafts';
import { toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe, formatNumber } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { PlanService } from '../../../core/services/plan.service';
import { ThemeService } from '../../../core/services/theme.service';
import { AuthService } from '../../../core/auth/auth.service';
import { PlanCard } from '../../../shared/components/plan-card';
import {
  BILLING_PERIOD_LABEL,
  BILLING_PERIOD_MONTHS,
  BillingPeriod,
  PLAN_FUNCTIONS,
  Plan,
  PlanImpact,
  PlanRequest,
  periodPrices,
} from '../../../shared/models/plan.model';

type PriceKey = 'monthlyPrice' | 'quarterlyPrice' | 'semiannualPrice' | 'annualPrice';

interface PriceField {
  key: PriceKey;
  period: BillingPeriod;
  /** Unit inside the field. */
  unit: string;
}

const PRICE_FIELDS: PriceField[] = [
  { key: 'monthlyPrice', period: 'MONTHLY', unit: '€/mes' },
  { key: 'quarterlyPrice', period: 'QUARTERLY', unit: '€/trim.' },
  { key: 'semiannualPrice', period: 'SEMIANNUAL', unit: '€/sem.' },
  { key: 'annualPrice', period: 'ANNUAL', unit: '€/año' },
];

/** Period selector of the client's card. */
const PERIOD_SHORT: Record<BillingPeriod, string> = { MONTHLY: 'Mes', QUARTERLY: 'Trim.', SEMIANNUAL: 'Sem.', ANNUAL: 'Año' };

/** A piece of the price-change notice (bold or not). */
interface Seg {
  text: string;
  strong?: boolean;
}

/**
 * Screen 33 · Plan editor (new and edit): data, prices per period, what it includes and settings on one
 * screen, with a live preview of the client's card and, when editing, who a price change reaches.
 */
@Component({
  selector: 'app-plan-form',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule, DecimalPipe, DraftNotice, PlanCard, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './plan-form.html',
  styleUrl: './plan-form.scss',
})
export class PlanForm {
  private readonly fb = inject(FormBuilder);
  private readonly planService = inject(PlanService);
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);
  private readonly locale = inject(LOCALE_ID);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  // Present only on the edit route (/trainer/plans/:id/edit).
  readonly id = input<string>();

  readonly isEdit = computed(() => !!this.id());
  readonly isTest = inject(AuthService).isTestAccount;
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** The server refused the name (another plan has it). */
  readonly nameTaken = signal(false);
  /** The plan as saved (edit): breadcrumb, title and the prices being changed. */
  readonly saved = signal<Plan | null>(null);
  /** Who a price change reaches, per period (edit); null while loading or if it failed. */
  readonly impact = signal<PlanImpact[] | null>(null);
  /** When the form was recovered from a draft (notice with "Descartar"). */
  readonly draftAt = signal<number | null>(null);
  /** Last time the draft was saved on the device ("Borrador guardado hace 5 s"). */
  readonly savedAt = signal<number | null>(null);
  private readonly now = signal(Date.now());
  /** Screen-reader message after reordering the points. */
  readonly announce = signal('');
  private readonly draftName = () => `plan-${this.id() ?? 'new'}`;

  readonly priceFields = PRICE_FIELDS;
  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodShort = PERIOD_SHORT;
  readonly functions = PLAN_FUNCTIONS;

  readonly form = this.fb.group({
    name: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(100)]),
    description: this.fb.nonNullable.control('', [Validators.maxLength(1000)]),
    monthlyPrice: this.fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
    quarterlyPrice: this.fb.control<number | null>(null, [Validators.min(0)]),
    semiannualPrice: this.fb.control<number | null>(null, [Validators.min(0)]),
    annualPrice: this.fb.control<number | null>(null, [Validators.min(0)]),
    features: this.fb.array<FormControl<string>>([]),
    reviewFrequencyDays: this.fb.nonNullable.control(15, [Validators.required, Validators.min(1)]),
    messagingEnabled: this.fb.nonNullable.control(false),
    analyticsEnabled: this.fb.nonNullable.control(false),
    pdfExportEnabled: this.fb.nonNullable.control(false),
    prioritySupport: this.fb.nonNullable.control(false),
    bodyMeasurements: this.fb.nonNullable.control(false),
    active: this.fb.nonNullable.control(true),
  });

  get featureControls(): FormControl<string>[] {
    return this.form.controls.features.controls;
  }

  /** Live form value (drives the hints, the notice and the preview). */
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly title = computed(() => {
    if (!this.isEdit()) return 'Nuevo plan';
    const name = this.saved()?.name;
    return name ? `Editar plan ${name}` : 'Editar plan';
  });

  readonly status = computed<{ text: string; icon: string } | null>(() => {
    if (this.saving()) return { text: 'Guardando…', icon: 'cloud_upload' };
    const at = this.savedAt();
    return at === null ? null : { text: `Borrador guardado ${this.ago(at, this.now())}`, icon: 'cloud_done' };
  });

  constructor() {
    queueMicrotask(() => {
      if (this.id()) {
        this.loadPlan(Number(this.id()));
        this.loadImpact(Number(this.id()));
      } else {
        this.addFeature();
        this.restoreDraft();
      }
    });
    const destroyRef = inject(DestroyRef);
    autosaveForm(this.form, this.draftName, destroyRef, (at) => {
      this.savedAt.set(at);
      this.now.set(at ?? Date.now());
    });
    const tick = setInterval(() => this.now.set(Date.now()), 5000);
    destroyRef.onDestroy(() => clearInterval(tick));
    this.form.controls.name.valueChanges.subscribe(() => this.nameTaken.set(false));
  }

  /** "ahora mismo", "hace 15 s", "hace 3 min", "hace 2 h"… */
  private ago(at: number, now: number): string {
    const s = Math.max(0, Math.floor((now - at) / 1000));
    if (s < 5) return 'ahora mismo';
    if (s < 60) return `hace ${Math.floor(s / 5) * 5} s`;
    return draftAge(at);
  }

  /** Unsaved changes from a previous visit (the form keeps saving them while you type). */
  private restoreDraft(): void {
    const d = drafts.load<ReturnType<PlanForm['form']['getRawValue']>>(this.draftName());
    if (!d) return;
    const arr = this.form.controls.features;
    arr.clear();
    (d.value.features ?? []).forEach((f) => arr.push(this.fb.nonNullable.control(f)));
    if (arr.length === 0) this.addFeature();
    const { features: _features, ...rest } = d.value;
    this.form.patchValue(rest);
    this.form.markAsDirty();
    this.draftAt.set(d.savedAt);
    this.savedAt.set(d.savedAt);
  }

  discardDraft(): void {
    drafts.clear(this.draftName());
    this.draftAt.set(null);
    if (this.id()) {
      this.loadPlan(Number(this.id()), false);
    } else {
      this.form.reset();
      this.form.controls.features.clear();
      this.addFeature();
    }
    this.form.markAsPristine();
    this.savedAt.set(null);
  }

  private loadPlan(planId: number, withDraft = true): void {
    this.loading.set(true);
    this.planService.findById(planId).subscribe({
      next: (plan: Plan) => {
        this.saved.set(plan);
        const arr = this.form.controls.features;
        arr.clear();
        (plan.features ?? []).forEach((f) => arr.push(this.fb.nonNullable.control(f)));
        if (arr.length === 0) this.addFeature();
        this.form.patchValue({
          name: plan.name,
          description: plan.description ?? '',
          monthlyPrice: plan.monthlyPrice,
          quarterlyPrice: plan.quarterlyPrice,
          semiannualPrice: plan.semiannualPrice,
          annualPrice: plan.annualPrice,
          reviewFrequencyDays: plan.reviewFrequencyDays,
          messagingEnabled: plan.messagingEnabled,
          analyticsEnabled: plan.analyticsEnabled,
          pdfExportEnabled: plan.pdfExportEnabled,
          prioritySupport: plan.prioritySupport,
          bodyMeasurements: plan.bodyMeasurements,
          active: plan.active,
        });
        this.form.markAsPristine();
        this.loading.set(false);
        if (withDraft) this.restoreDraft();
      },
      error: () => {
        this.loading.set(false);
        this.error.set('No se pudo cargar el plan.');
      },
    });
  }

  private loadImpact(planId: number): void {
    this.planService.impact(planId).subscribe({
      next: (rows) => this.impact.set(rows),
      error: () => this.impact.set(null),
    });
  }

  // ── Prices ──────────────────────────────────────────────────────────────

  private num(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  private money(v: number): string {
    return `${formatNumber(v, this.locale, '1.0-2')} €`;
  }

  /** €/mes equivalent of a period price (null when the period is not offered). */
  monthlyEquivalent(f: PriceField): number | null {
    const price = this.num(this.value()[f.key]);
    if (price === null) return null;
    return price / BILLING_PERIOD_MONTHS[f.period];
  }

  /** Saving vs. paying monthly, in % (null when it can't be computed). */
  savingPct(f: PriceField): number | null {
    if (f.period === 'MONTHLY') return null;
    const monthly = this.num(this.value().monthlyPrice);
    const price = this.num(this.value()[f.key]);
    if (!monthly || price === null) return null;
    const full = monthly * BILLING_PERIOD_MONTHS[f.period];
    return Math.round(((full - price) / full) * 1000) / 10;
  }

  /** Saved price of a period that is being changed (struck through inside the field), when editing. */
  was(f: PriceField): number | null {
    const plan = this.saved();
    if (!plan) return null;
    const old = this.num(plan[f.key]);
    if (old === null) return null;
    const now = this.num(this.value()[f.key]);
    return now !== null && Math.abs(now - old) < 0.005 ? null : old;
  }

  /**
   * "Subes el mensual de 85 € a 89 €. Se aplicará en la próxima renovación de 8 clientes con pago mensual.
   * Los 2 clientes con precio especial no cambian." One line per period whose price really changes for
   * someone (a period without its own price pays months × the monthly one).
   */
  readonly impactNotice = computed<Seg[][]>(() => {
    const plan = this.saved();
    const v = this.value();
    const newMonthly = this.num(v.monthlyPrice);
    if (!this.isEdit() || !plan || newMonthly === null) return [];
    const rows = this.impact();
    const lines: Seg[][] = [];
    const idle: string[] = [];
    for (const f of PRICE_FIELDS) {
      const months = BILLING_PERIOD_MONTHS[f.period];
      const oldOwn = this.num(plan[f.key]);
      const newOwn = this.num(v[f.key]);
      const oldPrice = oldOwn ?? plan.monthlyPrice * months;
      const newPrice = newOwn ?? newMonthly * months;
      if (Math.abs(oldPrice - newPrice) < 0.005) continue;
      const name = BILLING_PERIOD_LABEL[f.period].toLowerCase();
      const row = rows?.find((r) => r.period === f.period);
      if (rows && (!row || row.activeSubscriptions === 0)) {
        // Nobody pays it now: only worth saying for a price that is still offered.
        if (oldOwn !== null && newOwn !== null) idle.push(name);
        continue;
      }
      const segs: Seg[] = [];
      if (oldOwn !== null && newOwn === null) {
        segs.push({ text: `Dejas de ofrecer el ${name}: quien ya lo paga renovará a ${this.money(newPrice)} (${months} × mensual). ` });
      } else if (oldOwn === null) {
        segs.push({ text: `El ${name} pasa de ${this.money(oldPrice)} a ${this.money(newPrice)}. ` });
      } else {
        segs.push({ text: `${newPrice > oldPrice ? 'Subes' : 'Bajas'} el ${name} de ${this.money(oldPrice)} a ${this.money(newPrice)}. ` });
      }
      if (!row) {
        segs.push({ text: 'Se aplicará en la ' }, { text: 'próxima renovación', strong: true },
          { text: ` de los clientes con pago ${name} sin precio especial.` });
      } else {
        const affected = Math.max(0, row.activeSubscriptions - row.withCustomPrice - row.cancelling);
        if (affected > 0) {
          segs.push({ text: 'Se aplicará en la ' },
            { text: `próxima renovación de ${affected} ${affected === 1 ? 'cliente' : 'clientes'}`, strong: true },
            { text: ` con pago ${name}.` });
        } else {
          segs.push({ text: 'No cambia lo que paga ningún cliente actual.' });
        }
        if (row.withCustomPrice > 0) {
          segs.push({ text: row.withCustomPrice === 1
            ? ' El cliente con precio especial no cambia.'
            : ` Los ${row.withCustomPrice} clientes con precio especial no cambian.` });
        }
        if (row.cancelling > 0) {
          segs.push({ text: row.cancelling === 1
            ? ' 1 cliente se da de baja al final de su periodo y no renovará.'
            : ` ${row.cancelling} clientes se dan de baja al final de su periodo y no renovarán.` });
        }
      }
      lines.push(segs);
    }
    if (idle.length) {
      const list = idle.length === 1 ? idle[0] : `${idle.slice(0, -1).join(', el ')} ni el ${idle[idle.length - 1]}`;
      lines.push([{ text: `Nadie paga ahora el ${list}: el cambio solo afecta a las nuevas suscripciones.` }]);
    }
    return lines;
  });

  // ── Features ────────────────────────────────────────────────────────────

  /** "Título: descripción" → bold title (with its colon) and the rest, as in the client's card. */
  parts(value: string | null): { title: string; rest: string } | null {
    if (!value) return null;
    const i = value.indexOf(':');
    if (i <= 0 || i > 70) return { title: '', rest: value };
    return { title: value.slice(0, i + 1), rest: value.slice(i + 1) };
  }

  addFeature(focus = false): void {
    this.form.controls.features.push(this.fb.nonNullable.control(''));
    this.form.markAsDirty();
    if (focus) this.focusLater(`#pf-feat-${this.featureControls.length - 1}`);
  }

  removeFeature(i: number): void {
    this.form.controls.features.removeAt(i);
    this.form.markAsDirty();
    const left = this.featureControls.length;
    this.focusLater(left ? `#pf-feat-${Math.min(i, left - 1)}` : '#pf-add-feat');
  }

  /** Keyboard alternative to dragging (hidden ↑/↓ buttons and Alt + arrows in the text). */
  moveFeature(i: number, delta: number, refocus?: string): void {
    const j = this.move(i, i + delta);
    if (j === null) return;
    if (refocus) {
      const last = this.featureControls.length - 1;
      const id = refocus === 'pf-up' && j === 0 ? 'pf-down' : refocus === 'pf-down' && j === last ? 'pf-up' : refocus;
      this.focusLater(`#${id}-${j}`);
    }
  }

  dropFeature(e: CdkDragDrop<unknown>): void {
    this.move(e.previousIndex, e.currentIndex);
  }

  private move(from: number, to: number): number | null {
    const arr = this.form.controls.features;
    if (from === to || to < 0 || to >= arr.length) return null;
    const ctrl = arr.at(from);
    arr.removeAt(from, { emitEvent: false });
    arr.insert(to, ctrl);
    this.form.markAsDirty();
    const text = ctrl.value.trim() || 'Punto sin texto';
    this.announce.set(`«${text}» pasa a la posición ${to + 1} de ${arr.length}.`);
    return to;
  }

  /** Enter: next point, or a new one from the last (filled) point. Alt + ↑/↓: move the point. */
  onFeatureKey(e: KeyboardEvent, i: number): void {
    const last = this.featureControls.length - 1;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.isComposing) return;
      if (i < last) this.focusLater(`#pf-feat-${i + 1}`);
      else if (this.featureControls[i].value.trim()) this.addFeature(true);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const j = this.move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
      if (j !== null) this.focusLater(`#pf-feat-${j}`);
    }
  }

  /** Focus after Angular has updated the page (new, moved or removed rows). */
  private focusLater(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }

  // ── Preview ─────────────────────────────────────────────────────────────

  /** Light / dark preview of the card; by default the theme the trainer is using. */
  readonly pvTheme = signal<'light' | 'dark' | null>(null);
  readonly pvThemeShown = computed(() => this.pvTheme() ?? this.theme.resolved());
  /** Folded (under 1200 px the preview goes under the form). */
  readonly pvOpen = signal(true);
  readonly pvChoice = signal<BillingPeriod | null>(null);

  /** The plan as it is being typed, shaped like the API's (same price maths as the server). */
  readonly previewPlan = computed<Plan>(() => {
    const v = this.value();
    const price = (k: PriceKey) => this.num(v[k]);
    const features = (v.features ?? [])
      .map((f) => (f ?? '').trim().replace(/^[·•\-*]\s*/, ''))
      .filter((f) => f.length > 0);
    return {
      id: this.saved()?.id ?? 0,
      name: (v.name ?? '').trim() || 'Nombre del plan',
      description: (v.description ?? '').trim(),
      monthlyPrice: price('monthlyPrice') ?? 0,
      quarterlyPrice: price('quarterlyPrice'),
      semiannualPrice: price('semiannualPrice'),
      annualPrice: price('annualPrice'),
      prices: periodPrices({
        MONTHLY: price('monthlyPrice'),
        QUARTERLY: price('quarterlyPrice'),
        SEMIANNUAL: price('semiannualPrice'),
        ANNUAL: price('annualPrice'),
      }),
      features,
      reviewFrequencyDays: Math.max(1, Math.round(this.num(v.reviewFrequencyDays) ?? 1)),
      messagingEnabled: !!v.messagingEnabled,
      analyticsEnabled: !!v.analyticsEnabled,
      pdfExportEnabled: !!v.pdfExportEnabled,
      prioritySupport: !!v.prioritySupport,
      bodyMeasurements: !!v.bodyMeasurements,
      active: !!v.active,
      createdAt: '',
    };
  });

  /** Only the periods with a price. */
  readonly pvPeriods = computed(() => this.previewPlan().prices.map((p) => p.period));
  /** The period picked, or the longest one offered (shows the saving). */
  readonly pvPeriod = computed<BillingPeriod>(() => {
    const offered = this.pvPeriods();
    const choice = this.pvChoice();
    if (choice && offered.includes(choice)) return choice;
    return offered[offered.length - 1] ?? 'MONTHLY';
  });

  // ── Save ────────────────────────────────────────────────────────────────

  save(): void {
    if (this.saving() || this.loading()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusLater('#plan-form :is(input, textarea).ng-invalid');
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    const v = this.form.getRawValue();
    const features = v.features.map((f) => f.trim()).filter((f) => f.length > 0);
    const payload: PlanRequest = {
      name: v.name.trim(),
      description: v.description,
      monthlyPrice: this.num(v.monthlyPrice) ?? 0,
      quarterlyPrice: this.num(v.quarterlyPrice),
      semiannualPrice: this.num(v.semiannualPrice),
      annualPrice: this.num(v.annualPrice),
      features: features.length ? features.join('\n') : null,
      reviewFrequencyDays: v.reviewFrequencyDays,
      messagingEnabled: v.messagingEnabled,
      analyticsEnabled: v.analyticsEnabled,
      pdfExportEnabled: v.pdfExportEnabled,
      prioritySupport: v.prioritySupport,
      bodyMeasurements: v.bodyMeasurements,
      active: v.active,
    };

    const request = this.isEdit()
      ? this.planService.update(Number(this.id()), payload)
      : this.planService.create(payload);

    request.subscribe({
      next: () => {
        this.saving.set(false);
        drafts.clear(this.draftName());
        this.router.navigateByUrl('/trainer/plans');
      },
      error: (err) => {
        this.saving.set(false);
        // The server's message when it has one (a 409 is also "cuenta de pruebas").
        const message = apiErrorMessage(err, err?.status === 409 ? 'Ya existe un plan con ese nombre.' : 'No se pudo guardar el plan.');
        if (err?.status === 409 && /nombre/i.test(message)) {
          this.nameTaken.set(true);
          this.focusLater('#pf-name');
        }
        this.error.set(message);
      },
    });
  }
}
