import { SEX_LABEL, Sex } from '../../shared/models/lead.model';
import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { LeadService } from '../../core/services/lead.service';
import { PlanService } from '../../core/services/plan.service';
import { Plan } from '../../shared/models/plan.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { ThemeToggle } from '../../shared/components/theme-toggle';

type Step = 1 | 2 | 3;
type GoalId = 'FAT_LOSS' | 'MUSCLE' | 'HEALTH' | 'PERFORMANCE';
interface Goal { id: GoalId; label: string; icon: string; }

/** Quick goals: they go at the start of `objective` ("Objetivos: perder grasa, salud y hábitos. …"). */
const GOALS: Goal[] = [
  { id: 'FAT_LOSS', label: 'Perder grasa', icon: 'local_fire_department' },
  { id: 'MUSCLE', label: 'Ganar músculo', icon: 'fitness_center' },
  { id: 'HEALTH', label: 'Salud y hábitos', icon: 'favorite' },
  { id: 'PERFORMANCE', label: 'Rendimiento', icon: 'emoji_events' },
];
const GOAL_IDS = GOALS.map((g) => g.id);
const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: 'Sobre ti' },
  { n: 2, label: 'Tu objetivo' },
  { n: 3, label: 'Enviar' },
];
/** Same limit as the backend's `objective`. */
const OBJECTIVE_MAX = 1500;
const TEXT_MIN = 10;
/** What was typed, per tab: survives a reload, not closing the tab. */
const DRAFT_KEY = 'adrifit_apply_draft';
/** Needs a dot in the domain (the plain email validator accepts "ana@gmail"). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function minTrimmed(min: number) {
  return (c: AbstractControl<string>): ValidationErrors | null =>
    (c.value ?? '').trim().length >= min ? null : { minTrimmed: true };
}

/** "Quiero empezar": contact request in 3 short steps, reviewed by the trainer before any account exists. */
@Component({
  selector: 'app-apply-page',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DecimalPipe, NgTemplateOutlet, ThemeToggle],
  template: `
    <header class="top">
      <a routerLink="/" class="brand" aria-label="AdriFitt, inicio">
        <img src="brand/logo-96.png" alt="" width="30" height="30" /><span>Adri<em>Fitt</em></span>
      </a>
      <div class="top-end">
        <a routerLink="/login" class="login"><span class="q">¿Ya eres cliente?</span> <span class="go">Entrar</span></a>
        <app-theme-toggle class="theme" variant="icon" />
      </div>
    </header>

    <main class="wrap">
      @if (!sent()) {
        <h1>Empieza tu <span class="accent">cambio</span></h1>
        <p class="lead">{{ lead() }}</p>

        <ol class="steps" aria-label="Pasos de la solicitud">
          @for (s of steps; track s.n) {
            <li [class.done]="step() > s.n" [class.cur]="step() === s.n" [attr.aria-current]="step() === s.n ? 'step' : null">
              <i aria-hidden="true"></i>
              <small>
                @if (step() > s.n) {
                  <mat-icon aria-hidden="true">check_circle</mat-icon>{{ s.label }}<span class="sr"> (hecho)</span>
                } @else {
                  {{ s.n }} · {{ s.label }}
                }
              </small>
            </li>
          }
        </ol>

        <form [formGroup]="form" (ngSubmit)="primary()" novalidate>
          <h2 #stepTitle class="sr" tabindex="-1">Paso {{ step() }} de 3: {{ steps[step() - 1].label }}</h2>

          @switch (step()) {
            @case (1) {
              <div class="sec"><span>Tus datos</span><small>solo para responderte</small></div>
              <div class="row2">
                <div class="fld">
                  <label class="lbl" for="ap-first">Nombre</label>
                  <input id="ap-first" class="inpt" formControlName="firstName" autocomplete="given-name" maxlength="100"
                         [attr.aria-invalid]="invalid('firstName')" [attr.aria-describedby]="invalid('firstName') ? 'ap-first-err' : null" />
                  @if (invalid('firstName')) { <small class="err" id="ap-first-err">Escribe tu nombre.</small> }
                </div>
                <div class="fld">
                  <label class="lbl" for="ap-last">Apellidos</label>
                  <input id="ap-last" class="inpt" formControlName="lastName" autocomplete="family-name" maxlength="100"
                         [attr.aria-invalid]="invalid('lastName')" [attr.aria-describedby]="invalid('lastName') ? 'ap-last-err' : null" />
                  @if (invalid('lastName')) { <small class="err" id="ap-last-err">Escribe tus apellidos.</small> }
                </div>
              </div>
              <div class="fld">
                <label class="lbl" for="ap-email">Email</label>
                <input id="ap-email" class="inpt" type="email" formControlName="email" autocomplete="email" inputmode="email" maxlength="320"
                       autocapitalize="off" spellcheck="false" placeholder="tu@email.com"
                       [attr.aria-invalid]="invalid('email')" [attr.aria-describedby]="invalid('email') ? 'ap-email-err' : null" />
                @if (invalid('email')) { <small class="err" id="ap-email-err">Escribe un email válido.</small> }
              </div>
              <div class="fld">
                <label class="lbl" for="ap-phone">Teléfono <small>opcional</small></label>
                <input id="ap-phone" class="inpt" type="tel" formControlName="phone" autocomplete="tel" inputmode="tel" maxlength="30" />
              </div>
              <div class="fld" role="radiogroup" aria-labelledby="ap-sex-l" [attr.aria-describedby]="invalid('sex') ? 'ap-sex-hint ap-sex-err' : 'ap-sex-hint'">
                <span class="lbl" id="ap-sex-l">Sexo</span>
                <div class="sexes">
                  @for (o of sexOptions; track o[0]) {
                    <label class="choice" [class.on]="form.controls.sex.value === o[0]">
                      <input type="radio" formControlName="sex" [value]="o[0]" [attr.data-first]="$first ? 'sex' : null" />
                      <span>{{ o[1] }}</span>
                    </label>
                  }
                </div>
                <small class="hint" id="ap-sex-hint">Así te enviamos el cuestionario adecuado.</small>
                @if (invalid('sex')) { <small class="err" id="ap-sex-err">Indica tu sexo.</small> }
              </div>
            }

            @case (2) {
              <div class="sec" id="ap-goals-l"><span>Tu objetivo principal</span><small>elige uno o varios</small></div>
              <div class="goals" role="group" aria-labelledby="ap-goals-l">
                @for (g of goals; track g.id) {
                  <button type="button" class="goal" [class.on]="hasGoal(g.id)" [attr.aria-pressed]="hasGoal(g.id)" (click)="toggleGoal(g.id)">
                    <mat-icon aria-hidden="true">{{ g.icon }}</mat-icon><span>{{ g.label }}</span>
                  </button>
                }
              </div>

              <div class="sec"><label for="ap-text">Cuéntaselo a Adri</label><small [class.over]="tooLong()">{{ textLength() }}/{{ objectiveMax }}</small></div>
              <textarea id="ap-text" class="ta" formControlName="text" rows="3" [attr.maxlength]="objectiveMax"
                        placeholder="p. ej. Quiero perder 6 kg antes del verano. Entreno 3 días pero me cuesta ser constante con la dieta…"
                        [attr.aria-invalid]="invalid('text') || tooLong()"
                        [attr.aria-describedby]="invalid('text') || tooLong() ? 'ap-text-err' : null"></textarea>
              @if (tooLong()) {
                <small class="err" id="ap-text-err">Con los objetivos elegidos el texto pasa de {{ textMax() }} caracteres: acórtalo un poco.</small>
              } @else if (invalid('text')) {
                <small class="err" id="ap-text-err">Cuéntanos tu objetivo (mínimo {{ textMin }} caracteres).</small>
              }

              @if (plans().length) {
                <div class="sec" id="ap-plan-l"><span>Plan que te interesa</span><small>puedes cambiarlo luego</small></div>
                <div class="plans" role="radiogroup" aria-labelledby="ap-plan-l" [style.--cols]="planCols()">
                  @for (p of plans(); track p.id) {
                    <label class="pc" [class.on]="form.controls.planId.value === p.id">
                      <input type="radio" formControlName="planId" [value]="p.id" />
                      @if (form.controls.planId.value === p.id) { <span class="tick" aria-hidden="true"><mat-icon>check</mat-icon></span> }
                      <b>{{ p.name }}</b>
                      <span>desde</span>
                      <span class="price"><em>{{ p.monthlyPrice | number: digits(p.monthlyPrice) }}&nbsp;€</em>/mes</span>
                    </label>
                  }
                  <label class="pc" [class.on]="form.controls.planId.value === null">
                    <input type="radio" formControlName="planId" [value]="null" />
                    @if (form.controls.planId.value === null) { <span class="tick" aria-hidden="true"><mat-icon>check</mat-icon></span> }
                    <b>Aún no lo sé</b>
                    <span>Adri te recomienda uno</span>
                  </label>
                </div>
              }

              <ng-container [ngTemplateOutlet]="who" />
            }

            @case (3) {
              <div class="sec"><span>Tu solicitud</span><small>puedes editar cualquier dato</small></div>
              <ng-container [ngTemplateOutlet]="who" />

              <div class="box goal-box">
                <span class="ic brand" aria-hidden="true"><mat-icon>flag</mat-icon></span>
                <div class="txt">
                  <div class="hd">
                    <div class="t">Tu objetivo</div>
                    <button type="button" class="edit" (click)="goTo(2)" aria-label="Editar tu objetivo y el plan">Editar</button>
                  </div>
                  @if (chosenGoals().length) {
                    <ul class="chips" aria-label="Objetivos elegidos">
                      @for (g of chosenGoals(); track g.id) { <li><mat-icon aria-hidden="true">{{ g.icon }}</mat-icon>{{ g.label }}</li> }
                    </ul>
                  }
                  <p class="quote">{{ value().text?.trim() }}</p>
                  <div class="s">Plan: <strong>{{ planLabel() }}</strong></div>
                </div>
              </div>

              <label class="consent" [class.bad]="invalid('consent')">
                <input type="checkbox" formControlName="consent" [attr.aria-invalid]="invalid('consent')"
                       [attr.aria-describedby]="invalid('consent') ? 'ap-consent-err' : null" />
                <span>He leído la <a routerLink="/privacidad" target="_blank">política de privacidad</a> y acepto que AdriFitt use estos datos para responder a mi solicitud. No los compartimos con nadie.</span>
              </label>
              @if (invalid('consent')) { <small class="err" id="ap-consent-err">Necesitamos tu permiso para responderte.</small> }

              @if (error()) { <div class="alert error err-box" role="alert"><mat-icon>error</mat-icon><span>{{ error() }}</span></div> }
            }
          }

          <!-- Honeypot: invisible to people, bots fill it. -->
          <div class="hp" aria-hidden="true">
            <label for="ap-website">Web</label>
            <input id="ap-website" formControlName="website" tabindex="-1" autocomplete="off" />
          </div>

          <p class="note"><mat-icon aria-hidden="true">lock</mat-icon><span>Solo lo lee Adri. Revisa cada solicitud personalmente y responde en 24-48 h. Solo para mayores de 18 años.</span></p>

          <div class="bar">
            <div class="bar-in">
              @if (step() === 1) {
                <a routerLink="/" class="back" aria-label="Volver al inicio" title="Volver al inicio"><mat-icon>arrow_back</mat-icon></a>
              } @else {
                <button type="button" class="back" (click)="back()" aria-label="Atrás" title="Atrás" [disabled]="sending()"><mat-icon>arrow_back</mat-icon></button>
              }
              <button type="submit" class="next" [disabled]="sending()">
                @if (step() < 3) {
                  Siguiente <mat-icon aria-hidden="true">arrow_forward</mat-icon>
                } @else if (sending()) {
                  Enviando…
                } @else {
                  Enviar solicitud <mat-icon aria-hidden="true">send</mat-icon>
                }
              </button>
            </div>
          </div>
        </form>

        <ng-template #who>
          <div class="box who" [class.full]="step() === 3">
            <span class="ic ok" aria-hidden="true"><mat-icon>person</mat-icon></span>
            <div class="txt">
              <div class="t">{{ fullName() }}@if (sexLabel()) { · {{ sexLabel() }} }</div>
              <div class="s">{{ value().email }}@if (value().phone?.trim()) {<span class="sep"> · </span><span class="ph">{{ value().phone?.trim() }}</span>}</div>
            </div>
            <button type="button" class="edit" (click)="goTo(1)" aria-label="Editar tus datos">Editar</button>
          </div>
        </ng-template>
      } @else {
        <div class="card">
          <div class="state" role="status">
            <div class="big-icon"><mat-icon>mark_email_read</mat-icon></div>
            <h2>¡Solicitud enviada!</h2>
            <p>Gracias, {{ form.controls.firstName.value }}. Adri la revisará personalmente y te escribirá a
              <strong>{{ form.controls.email.value }}</strong>, normalmente en 24-48 horas.</p>
            <p>Si encaja, recibirás un cuestionario para conocerte mejor. Revisa también la carpeta de spam.</p>
            <a routerLink="/" class="btn btn-outline">Volver al inicio</a>
          </div>
        </div>
      }
    </main>
  `,
  styleUrl: './public-page.scss',
})
export class ApplyPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly leads = inject(LeadService);
  private readonly planService = inject(PlanService);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly stepTitle = viewChild<ElementRef<HTMLElement>>('stepTitle');

  readonly steps = STEPS;
  readonly goals = GOALS;
  readonly textMin = TEXT_MIN;
  readonly objectiveMax = OBJECTIVE_MAX;
  readonly plans = signal<Plan[]>([]);
  readonly sexOptions = Object.entries(SEX_LABEL) as [Sex, string][];
  readonly step = signal<Step>(1);
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly error = signal<string | null>(null);
  /** Plan from the link (?plan=) or the draft, applied once the active plans arrive. */
  private pendingPlanId: number | null = null;
  /** The ?plan= already applied (saved in the draft): a reload keeps a plan changed afterwards. */
  private linkPlanId: number | null = null;
  private plansLoaded = false;

  readonly form = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(100)]],
    lastName: ['', [Validators.required, Validators.maxLength(100)]],
    email: ['', [Validators.required, Validators.email, Validators.pattern(EMAIL_PATTERN), Validators.maxLength(320)]],
    phone: ['', [Validators.maxLength(30)]],
    sex: this.fb.control<Sex | null>(null, Validators.required),
    goals: this.fb.nonNullable.control<GoalId[]>([]),
    text: ['', [Validators.required, minTrimmed(TEXT_MIN)]],
    planId: this.fb.control<number | null>(null),
    consent: [false, Validators.requiredTrue],
    website: [''],
  });

  readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  readonly fullName = computed(() => `${this.value().firstName?.trim() ?? ''} ${this.value().lastName?.trim() ?? ''}`.trim());
  readonly sexLabel = computed(() => {
    const s = this.value().sex;
    return s ? SEX_LABEL[s] : '';
  });
  readonly chosenGoals = computed(() => GOALS.filter((g) => (this.value().goals ?? []).includes(g.id)));
  /** "Objetivos: perder grasa, salud y hábitos. " (empty without goals). */
  readonly goalsPrefix = computed(() => {
    const list = this.chosenGoals().map((g) => g.label.toLowerCase());
    if (!list.length) return '';
    return `${list.length === 1 ? 'Objetivo' : 'Objetivos'}: ${list.join(', ')}. `;
  });
  readonly textLength = computed(() => (this.value().text ?? '').length);
  readonly textMax = computed(() => OBJECTIVE_MAX - this.goalsPrefix().length);
  readonly tooLong = computed(() => this.goalsPrefix().length + (this.value().text ?? '').trim().length > OBJECTIVE_MAX);
  readonly planCols = computed(() => {
    const n = this.plans().length + 1;
    return n === 4 ? 2 : Math.min(n, 3);
  });
  readonly planLabel = computed(() => {
    const id = this.value().planId;
    const p = this.plans().find((x) => x.id === id);
    return p ? p.name : 'aún no lo sé';
  });
  readonly lead = computed(() => {
    const name = this.value().firstName?.trim();
    switch (this.step()) {
      case 1:
        return 'Cuéntanos quién eres. Adri revisará tu solicitud personalmente.';
      case 2:
        return name ? `Hola, ${name}. ¿Qué quieres conseguir?` : '¿Qué quieres conseguir?';
      default:
        return name ? `Ya casi está, ${name}. Comprueba tus datos y envía la solicitud.` : 'Ya casi está. Comprueba tus datos y envía la solicitud.';
    }
  });

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.saveDraft());
  }

  ngOnInit(): void {
    const n = Number(this.route.snapshot.queryParamMap.get('plan'));
    const fromLink = Number.isInteger(n) && n > 0 ? n : null;
    const draftLink = this.restoreDraft();
    // A plan picked on the landing wins over the draft, unless the draft already started from that link.
    if (fromLink !== null && draftLink !== fromLink) this.pendingPlanId = fromLink;
    this.linkPlanId = fromLink;
    this.saveDraft();
    this.planService.findAll(true).subscribe({
      next: (list) => {
        this.plans.set(list);
        this.plansLoaded = true;
        const id = this.pendingPlanId;
        this.form.controls.planId.setValue(id !== null && list.some((p) => p.id === id) ? id : null);
      },
      error: () => undefined,
    });
  }

  invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  hasGoal(id: GoalId): boolean {
    return (this.value().goals ?? []).includes(id);
  }

  toggleGoal(id: GoalId): void {
    const current = this.form.controls.goals.value;
    const next = current.includes(id) ? current.filter((g) => g !== id) : [...current, id];
    // Keep the order of the cards, whatever the order of the taps.
    this.form.controls.goals.setValue(GOAL_IDS.filter((g) => next.includes(g)));
  }

  /** Whole euros without decimals ("117 €"), otherwise two ("117,50 €"). */
  digits(price: number): string {
    return Number.isInteger(price) ? '1.0-0' : '1.2-2';
  }

  /** "Siguiente" on steps 1-2 (also Enter in a field), "Enviar solicitud" on step 3. */
  primary(): void {
    if (this.sending()) return;
    const step = this.step();
    if (!this.stepValid(step)) {
      this.touchStep(step);
      this.focusFirstInvalid(step);
      return;
    }
    if (step < 3) this.goTo((step + 1) as Step);
    else this.submit();
  }

  back(): void {
    if (this.step() > 1) this.goTo((this.step() - 1) as Step);
  }

  goTo(step: Step): void {
    this.error.set(null);
    this.step.set(step);
    this.saveDraft();
    this.scrollToTop();
    // After the new step is drawn: screen readers hear "Paso 2 de 3: Tu objetivo".
    setTimeout(() => this.stepTitle()?.nativeElement.focus({ preventScroll: true }));
  }

  /** On phones the page scrolls in body, not the window (overflow-x: hidden on html and body, styles.scss). */
  private scrollToTop(behavior: ScrollBehavior = 'auto'): void {
    window.scrollTo({ top: 0, behavior });
    document.body.scrollTo({ top: 0, behavior });
  }

  private stepControls(step: Step): (keyof typeof this.form.controls)[] {
    if (step === 1) return ['firstName', 'lastName', 'email', 'phone', 'sex'];
    if (step === 2) return ['text'];
    return ['consent'];
  }

  private stepValid(step: Step): boolean {
    const ok = this.stepControls(step).every((n) => this.form.controls[n].valid);
    return step === 2 ? ok && !this.tooLong() : ok;
  }

  private touchStep(step: Step): void {
    this.stepControls(step).forEach((n) => this.form.controls[n].markAsTouched());
  }

  private focusFirstInvalid(step: Step): void {
    const ids: Partial<Record<keyof typeof this.form.controls, string>> = {
      firstName: '#ap-first', lastName: '#ap-last', email: '#ap-email', phone: '#ap-phone',
      sex: 'input[data-first="sex"]', text: '#ap-text', consent: '.consent input',
    };
    const name = this.stepControls(step).find((n) => this.form.controls[n].invalid || (n === 'text' && this.tooLong()));
    const selector = name ? ids[name] : null;
    if (selector) setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }

  private submit(): void {
    // A step edited and left invalid (e.g. via "Editar"): go back to it.
    const broken = ([1, 2] as Step[]).find((s) => !this.stepValid(s));
    if (broken) {
      this.goTo(broken);
      this.touchStep(broken);
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const v = this.form.getRawValue();
    this.leads
      .contact({
        firstName: v.firstName.trim(),
        lastName: v.lastName.trim(),
        email: v.email.trim(),
        phone: v.phone.trim() || null,
        sex: v.sex,
        planId: v.planId,
        objective: this.goalsPrefix() + v.text.trim(),
        consent: v.consent,
        website: v.website,
      })
      .subscribe({
        next: () => {
          this.sending.set(false);
          this.sent.set(true);
          this.clearDraft();
          this.scrollToTop('smooth');
        },
        error: (err) => {
          this.sending.set(false);
          this.error.set(apiErrorMessage(err, 'No se pudo enviar la solicitud. Inténtalo de nuevo.'));
        },
      });
  }

  // ── Draft (sessionStorage) ──────────────────────────────────────────────

  private saveDraft(): void {
    if (this.sent()) return;
    const v = this.form.getRawValue();
    const draft = {
      step: this.step(),
      firstName: v.firstName,
      lastName: v.lastName,
      email: v.email,
      phone: v.phone,
      sex: v.sex,
      goals: v.goals,
      text: v.text,
      // Until the plans arrive the control is still empty: keep the remembered one.
      planId: this.plansLoaded ? v.planId : this.pendingPlanId,
      linkPlan: this.linkPlanId,
    };
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* private mode or storage full: the form still works */
    }
  }

  private clearDraft(): void {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* nothing to clear */
    }
  }

  /** Puts back what was typed in this tab; returns the ?plan= the draft started from. */
  private restoreDraft(): number | null {
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(DRAFT_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;
    let d: Record<string, unknown>;
    try {
      d = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    const str = (k: string, max: number) => (typeof d[k] === 'string' ? (d[k] as string).slice(0, max) : '');
    const sex = typeof d['sex'] === 'string' && d['sex'] in SEX_LABEL ? (d['sex'] as Sex) : null;
    const goals = Array.isArray(d['goals']) ? GOAL_IDS.filter((g) => (d['goals'] as unknown[]).includes(g)) : [];
    const planId = typeof d['planId'] === 'number' && Number.isInteger(d['planId']) ? (d['planId'] as number) : null;
    this.pendingPlanId = planId;
    this.form.patchValue({
      firstName: str('firstName', 100),
      lastName: str('lastName', 100),
      email: str('email', 320),
      phone: str('phone', 30),
      sex,
      goals,
      text: str('text', OBJECTIVE_MAX),
    });
    // Fields that were filled in show their errors straight away.
    (['firstName', 'lastName', 'email', 'text'] as const).forEach((n) => {
      if (this.form.controls[n].value) this.form.controls[n].markAsTouched();
    });
    // Back to the step it was on, but never past a step that is not complete.
    const saved = d['step'] === 2 || d['step'] === 3 ? (d['step'] as Step) : 1;
    let step: Step = saved;
    if (step >= 2 && !this.stepValid(1)) step = 1;
    else if (step === 3 && !this.stepValid(2)) step = 2;
    this.step.set(step);
    return typeof d['linkPlan'] === 'number' ? (d['linkPlan'] as number) : null;
  }
}
