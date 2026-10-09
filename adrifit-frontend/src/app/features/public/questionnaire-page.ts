import { Component, ElementRef, LOCALE_ID, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe, formatDate } from '@angular/common';
import { FormControl, FormGroup, FormRecord, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { debounceTime } from 'rxjs';
import { LeadService } from '../../core/services/lead.service';
import { NotifyService } from '../../core/services/notify.service';
import { PlanService } from '../../core/services/plan.service';
import { ThemeToggle } from '../../shared/components/theme-toggle';
import {
  Questionnaire,
  QuestionnaireInfo,
  QuestionnaireTemplate,
  SEX_LABEL,
  Sex,
  TemplateSection,
} from '../../shared/models/lead.model';
import { PhotoPose } from '../../shared/models/photo.model';
import { BILLING_PERIOD_LABEL, BILLING_PERIODS, BillingPeriod, Plan, PlanPeriodPrice } from '../../shared/models/plan.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { compressImage, UnsupportedImageError } from '../../shared/utils/image-compress';
import { PublicFrame } from './public-frame';

/** A step of the form: personal data, measurements, one per template section, and the last one. */
type Step =
  | { kind: 'personal'; title: string }
  | { kind: 'measures'; title: string }
  | { kind: 'section'; title: string; section: TemplateSection }
  | { kind: 'final'; title: string };

/** Something to fix: `id` is the field it belongs to (gets the focus and the message). */
interface Problem { id: string; msg: string; }

/** A photo ready to send, in its slot. */
interface QPhoto { file: File; url: string; pose: PhotoPose; }

type SaveState = 'idle' | 'saved' | 'error';

/** What the form holds (the answers and measurements of the template the link brings). */
interface FormValue {
  birthDate: string;
  sex: Sex | null;
  heightCm: number | null;
  weightKg: number | null;
  answers: Record<string, string>;
  measurements: Record<string, number | null>;
  planId: number | null;
  billingPeriod: BillingPeriod;
  healthConsent: boolean;
}

const MAX_PHOTOS = 6;
/** Guided slots; the rest («Otra») up to MAX_PHOTOS. */
const SLOTS: { pose: Exclude<PhotoPose, 'OTHER'>; label: string }[] = [
  { pose: 'FRONT', label: 'Frente' },
  { pose: 'SIDE', label: 'Perfil' },
  { pose: 'BACK', label: 'Espalda' },
];
const MAX_EXTRAS = MAX_PHOTOS - SLOTS.length;
/** Same limit as the backend for each answer. */
const ANSWER_MAX = 2000;
/** A health question answered yes: "Sí: <which>" (the backend asks for the which). */
const YES = 'Sí: ';

/** Lowercase, without accents nor spaces around. */
function plain(text: string): string {
  return text.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Yes/no of a health question from its answer ("No", "Sí: …"); a free text of before counts as yes. */
export function healthChoice(answer: string | null | undefined): 'SI' | 'NO' | null {
  const t = (answer ?? '').trim();
  if (!t) return null;
  return plain(t) === 'no' ? 'NO' : 'SI';
}

/** What comes after "Sí: " (a free text of before, whole). */
export function healthDetail(answer: string | null | undefined): string {
  const v = answer ?? '';
  if (v.startsWith(YES)) return v.slice(YES.length);
  const n = plain(v);
  if (n === 'no' || n === 'si' || n === 'si:') return '';
  return v.replace(/^\s*s[ií]\s*[:,]\s*/i, '');
}

/**
 * The trainer's initial questionnaire (public link with a personal token). Which one (Básico,
 * Premium mujer, Premium hombre, or the trainer's edited version) comes from the server with the link.
 * One step per section, fixed header with the progress and a fixed bottom bar (mockup 53).
 */
@Component({
  selector: 'app-questionnaire-page',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DecimalPipe, PublicFrame, ThemeToggle],
  templateUrl: './questionnaire-page.html',
  styleUrl: './questionnaire-page.scss',
})
export class QuestionnairePage implements OnInit, OnDestroy {
  private readonly leads = inject(LeadService);
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly titleEl = viewChild<ElementRef<HTMLElement>>('stepTitle');

  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly sexOptions = Object.entries(SEX_LABEL) as [Sex, string][];
  readonly scale = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly slots = SLOTS;
  readonly maxPhotos = MAX_PHOTOS;
  readonly maxExtras = MAX_EXTRAS;
  readonly answerMax = ANSWER_MAX;
  readonly token = this.route.snapshot.paramMap.get('token') ?? '';
  /** Latest birth date accepted by the date picker. */
  readonly maxBirthDate = '2015-01-01';

  readonly info = signal<QuestionnaireInfo | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly plans = signal<Plan[]>([]);
  readonly step = signal(0);
  /** Steps whose errors are on screen (after trying to leave them or to send). */
  readonly shown = signal<ReadonlySet<number>>(new Set());
  /** Came from «Revisa antes de enviar»: the main button goes straight back to the last step. */
  readonly returnToReview = signal(false);
  readonly sending = signal(false);
  readonly done = signal(false);
  readonly serverError = signal<string | null>(null);
  readonly photos = signal<QPhoto[]>([]);
  readonly photoErrors = signal<string[]>([]);
  /** Slot whose photos are being prepared (resized), null when none. */
  readonly preparing = signal<PhotoPose | null>(null);
  readonly saveState = signal<SaveState>('idle');
  /** Bumped on every save: the «Guardado» pill lights up again. */
  readonly savedTick = signal(0);

  readonly form = new FormGroup({
    birthDate: new FormControl('', { nonNullable: true }),
    sex: new FormControl<Sex | null>(null),
    heightCm: new FormControl<number | null>(null),
    weightKg: new FormControl<number | null>(null),
    answers: new FormRecord<FormControl<string>>({}),
    measurements: new FormRecord<FormControl<number | null>>({}),
    planId: new FormControl<number | null>(null),
    billingPeriod: new FormControl<BillingPeriod>('MONTHLY', { nonNullable: true }),
    healthConsent: new FormControl(false, { nonNullable: true }),
  });
  /** The form's value as a signal: errors, review and periods follow it. */
  readonly value = signal<FormValue>(this.form.getRawValue());
  private plansLoaded = false;

  readonly template = computed<QuestionnaireTemplate | null>(() => this.info()?.template ?? null);
  readonly steps = computed<Step[]>(() => {
    const t = this.template();
    if (!t) return [];
    const steps: Step[] = [{ kind: 'personal', title: 'Datos personales' }];
    if (t.measurements.length) steps.push({ kind: 'measures', title: 'Medidas iniciales' });
    t.sections.forEach((s) => steps.push({ kind: 'section', title: s.title, section: s }));
    const client = !!this.info()?.forClient;
    steps.push({ kind: 'final', title: t.photos ? (client ? 'Fotos' : 'Fotos y plan') : client ? 'Último paso' : 'Tu plan' });
    return steps;
  });
  readonly current = computed<Step | undefined>(() => this.steps()[this.step()]);
  readonly lastStep = computed(() => this.steps().length - 1);
  readonly isLast = computed(() => this.step() === this.lastStep());
  readonly problems = computed<Problem[][]>(() => {
    const v = this.value();
    return this.steps().map((_, i) => this.validate(i, v));
  });
  readonly fullName = computed(() => {
    const i = this.info();
    return [i?.firstName, i?.lastName].filter(Boolean).join(' ');
  });
  /** The template's subtitle as a sentence (edited templates may leave it empty). */
  readonly intro = computed(() => {
    const s = this.template()?.subtitle?.trim();
    if (!s) return '';
    return /[.!?…]$/.test(s) ? s : s + '.';
  });
  /** «Caduca el 15 oct» (or today / tomorrow). */
  readonly expiresLabel = computed(() => {
    const iso = this.info()?.expiresAt;
    if (!iso) return null;
    const end = new Date(iso);
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(end) - day(new Date())) / 86_400_000);
    if (days <= 0) return 'Caduca hoy';
    if (days === 1) return 'Caduca mañana';
    return 'Caduca el ' + formatDate(end, 'd MMM', this.locale);
  });

  readonly extras = computed(() => this.photos().filter((p) => p.pose === 'OTHER'));
  readonly selectedPlan = computed(() => this.plans().find((p) => p.id === this.value().planId));
  readonly periods = computed<PlanPeriodPrice[]>(() => this.selectedPlan()?.prices ?? []);

  constructor() {
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.value.set(this.form.getRawValue()));
    this.form.valueChanges.pipe(debounceTime(300), takeUntilDestroyed()).subscribe(() => this.saveDraft());
    // A plan without the chosen period (e.g. no annual price) falls back to its first one.
    this.form.controls.planId.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.fitPeriod());
  }

  ngOnInit(): void {
    this.leads.questionnaireInfo(this.token).subscribe({
      next: (info) => {
        this.info.set(info);
        if (info.state === 'OPEN' && info.template) this.start(info, info.template);
      },
      error: (err) => this.loadError.set(apiErrorMessage(err, 'No se pudo abrir el cuestionario. Revisa tu conexión.')),
    });
    this.planService.findAll(true).subscribe({
      next: (p) => {
        this.plans.set(p);
        this.plansLoaded = true;
        this.fitPlan();
      },
      error: (err) => this.notify.error(err, 'No se pudieron cargar los planes. Puedes enviar el cuestionario igualmente.'),
    });
  }

  ngOnDestroy(): void {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
  }

  // ── Template helpers ────────────────────────────────────────────────────

  /** Message for a field of the current step, once its errors are on screen. */
  err(id: string): string | null {
    const i = this.step();
    if (!this.shown().has(i)) return null;
    return this.problems()[i]?.find((p) => p.id === id)?.msg ?? null;
  }

  readonly healthChoice = healthChoice;
  readonly healthDetail = healthDetail;

  /** «No» / «Sí» of a health question: no keeps nothing else, yes asks which. */
  setHealth(id: string, choice: 'SI' | 'NO'): void {
    const c = this.form.controls.answers.controls[id];
    if (!c) return;
    c.setValue(choice === 'NO' ? 'No' : YES + healthDetail(c.value === 'No' ? '' : c.value));
    c.markAsDirty();
  }

  setHealthDetail(id: string, text: string): void {
    const c = this.form.controls.answers.controls[id];
    if (!c) return;
    c.setValue(YES + text.slice(0, ANSWER_MAX - YES.length));
    c.markAsDirty();
  }

  stepOk(i: number): boolean {
    return !this.problems()[i]?.length;
  }

  photoFor(pose: PhotoPose): QPhoto | undefined {
    return this.photos().find((p) => p.pose === pose);
  }

  /** «Revisión semanal», «Revisión quincenal»… from the plan's check-in frequency. */
  reviewLabel(p: Plan): string {
    const d = p.reviewFrequencyDays;
    if (d === 7) return 'Revisión semanal';
    if (d === 14 || d === 15) return 'Revisión quincenal';
    if (d >= 28 && d <= 31) return 'Revisión mensual';
    return d > 0 ? `Revisión cada ${d} días` : 'Revisión con Adri';
  }

  /** Whole euros without decimals («117»), otherwise two («117,50»). */
  digits(price: number): string {
    return Number.isInteger(price) ? '1.0-0' : '1.2-2';
  }

  // ── Navigation ──────────────────────────────────────────────────────────

  /** «Siguiente» (also Enter in a field), «Volver a revisar» or «Enviar cuestionario». */
  primary(): void {
    if (this.sending()) return;
    if (this.isLast()) {
      this.submit();
      return;
    }
    const i = this.step();
    if (!this.stepOk(i)) {
      this.showErrors(i);
      this.focusFirstProblem(i);
      return;
    }
    this.goTo(this.returnToReview() ? this.lastStep() : i + 1);
  }

  back(): void {
    if (this.step() > 0 && !this.sending()) this.goTo(this.step() - 1);
  }

  /** From «Revisa antes de enviar»: edit that step and come back. */
  edit(i: number): void {
    this.returnToReview.set(true);
    if (!this.stepOk(i)) this.showErrors(i);
    this.goTo(i);
  }

  private goTo(i: number): void {
    this.serverError.set(null);
    this.step.set(Math.max(0, Math.min(i, this.lastStep())));
    if (this.isLast()) this.returnToReview.set(false);
    this.saveDraft();
    this.scrollToTop();
    // After the new step is drawn: screen readers hear its title.
    setTimeout(() => this.titleEl()?.nativeElement.focus({ preventScroll: true }));
  }

  private showErrors(i: number): void {
    this.shown.update((s) => new Set(s).add(i));
  }

  private focusFirstProblem(i: number): void {
    const id = this.problems()[i]?.[0]?.id;
    if (id) setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('#' + CSS.escape(id))?.focus());
  }

  /** On phones the page scrolls in body, not the window (overflow-x: hidden on html and body, styles.scss). */
  private scrollToTop(behavior: ScrollBehavior = 'auto'): void {
    window.scrollTo({ top: 0, behavior });
    document.body.scrollTo({ top: 0, behavior });
  }

  // ── Photos ──────────────────────────────────────────────────────────────

  async addPhotos(event: Event, pose: PhotoPose): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length || this.preparing()) return;
    const room = pose === 'OTHER' ? MAX_EXTRAS - this.extras().length : this.photoFor(pose) ? 0 : 1;
    this.preparing.set(pose);
    const problems: string[] = [];
    for (const f of files.slice(0, Math.max(0, room))) {
      try {
        const small = await compressImage(f);
        this.photos.update((list) => [...list, { file: small, url: URL.createObjectURL(small), pose }]);
      } catch (e) {
        problems.push(e instanceof UnsupportedImageError ? e.message : `No se pudo leer «${f.name}».`);
      }
    }
    if (files.length > room) problems.push(`Como máximo ${MAX_PHOTOS} fotos: ${SLOTS.length} guiadas y ${MAX_EXTRAS} más.`);
    this.preparing.set(null);
    this.photoErrors.set(problems);
  }

  removePhoto(photo: QPhoto): void {
    URL.revokeObjectURL(photo.url);
    this.photos.update((list) => list.filter((p) => p !== photo));
    this.photoErrors.set([]);
    // The button is gone: the focus goes to the slot that takes its place.
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('#qp-add-' + photo.pose)?.focus());
  }

  // ── Submit ──────────────────────────────────────────────────────────────

  private submit(): void {
    const bad = this.problems().findIndex((p) => p.length);
    if (bad >= 0) {
      this.showErrors(bad);
      if (bad !== this.step()) {
        this.returnToReview.set(true);
        this.goTo(bad);
      }
      this.focusFirstProblem(bad);
      return;
    }
    if (this.preparing()) return;
    const t = this.template()!;
    const v = this.form.getRawValue();
    const measurements: Record<string, number> = {};
    t.measurements.forEach((m) => {
      const n = v.measurements[m.key];
      if (n != null) measurements[m.key] = Number(n);
    });
    const answers: Record<string, string> = {};
    Object.entries(v.answers).forEach(([k, a]) => {
      if (a != null && String(a).trim()) answers[k] = String(a).trim();
    });
    const payload: Questionnaire = {
      birthDate: v.birthDate,
      sex: t.sex ?? v.sex ?? null,
      heightCm: Number(v.heightCm),
      weightKg: Number(v.weightKg),
      answers,
      measurements,
      planId: this.info()?.forClient ? null : v.planId ?? null,
      billingPeriod: !this.info()?.forClient && v.planId ? v.billingPeriod ?? 'MONTHLY' : null,
      healthConsent: v.healthConsent,
    };
    // Guided slots first (front, side, back), then the extra ones.
    const order: PhotoPose[] = ['FRONT', 'SIDE', 'BACK', 'OTHER'];
    const photos = t.photos
      ? [...this.photos()].sort((a, b) => order.indexOf(a.pose) - order.indexOf(b.pose)).map((p) => ({ file: p.file, pose: p.pose }))
      : [];
    this.sending.set(true);
    this.serverError.set(null);
    this.leads.submitQuestionnaire(this.token, payload, photos).subscribe({
      next: () => {
        this.sending.set(false);
        this.done.set(true);
        this.clearDraft();
        this.scrollToTop('smooth');
      },
      error: (err) => {
        this.sending.set(false);
        this.serverError.set(apiErrorMessage(err, err?.status === 413
          ? 'Las fotos ocupan demasiado. Quita alguna e inténtalo de nuevo.'
          : 'No se pudo enviar el cuestionario. Inténtalo de nuevo.'));
      },
    });
  }

  private validate(index: number, v: FormValue): Problem[] {
    const step = this.steps()[index];
    const t = this.template();
    const e: Problem[] = [];
    if (!step || !t) return e;
    if (step.kind === 'personal') {
      const birth = v.birthDate ? new Date(v.birthDate) : null;
      if (!birth) e.push({ id: 'qp-birth', msg: 'Indica tu fecha de nacimiento.' });
      else if (Number.isNaN(birth.getTime()) || v.birthDate > this.maxBirthDate || v.birthDate < '1900-01-01') {
        e.push({ id: 'qp-birth', msg: 'La fecha de nacimiento no es válida.' });
      }
      if (!t.sex && !v.sex) e.push({ id: 'qp-sex', msg: 'Indica tu sexo.' });
      if (!v.weightKg || v.weightKg < 30 || v.weightKg > 300) e.push({ id: 'qp-weight', msg: 'Indica tu peso (30‑300 kg).' });
      if (!v.heightCm || v.heightCm < 100 || v.heightCm > 250) e.push({ id: 'qp-height', msg: 'Indica tu altura (100‑250 cm).' });
    } else if (step.kind === 'measures') {
      for (const m of t.measurements) {
        const n = v.measurements[m.key];
        if (n == null || !(n >= 15 && n <= 250)) e.push({ id: 'qm-' + m.key, msg: 'Indica la medida (15‑250 cm).' });
      }
    } else if (step.kind === 'section') {
      for (const q of step.section.questions) {
        if (q.goal && !v.answers[q.id]?.trim()) e.push({ id: 'qa-' + q.id, msg: 'Cuéntanos tu objetivo.' });
        if (q.health && q.type !== 'SCALE') {
          const choice = healthChoice(v.answers[q.id]);
          if (!choice) e.push({ id: 'qa-' + q.id, msg: 'Responde sí o no.' });
          else if (choice === 'SI' && !healthDetail(v.answers[q.id]).trim()) e.push({ id: 'qa-' + q.id + '-d', msg: 'Indica cuál.' });
        }
      }
    } else if (!v.healthConsent) {
      e.push({ id: 'qp-consent', msg: 'Necesitamos tu consentimiento para tratar tus datos de salud.' });
    }
    return e;
  }

  // ── Start, plans and draft ──────────────────────────────────────────────

  /** Builds the template's fields, puts back the draft and goes to the step it was on. */
  private start(info: QuestionnaireInfo, t: QuestionnaireTemplate): void {
    const answers = this.form.controls.answers;
    t.sections.forEach((s) => s.questions.forEach((q) => {
      if (!answers.contains(q.id)) answers.addControl(q.id, new FormControl('', { nonNullable: true }), { emitEvent: false });
    }));
    const measures = this.form.controls.measurements;
    t.measurements.forEach((m) => {
      if (!measures.contains(m.key)) measures.addControl(m.key, new FormControl<number | null>(null), { emitEvent: false });
    });
    const draft = this.restoreDraft();
    if (!draft?.hasPlan && info.preferredPlanId) this.form.controls.planId.setValue(info.preferredPlanId, { emitEvent: false });
    this.value.set(this.form.getRawValue());
    this.fitPlan();
    if (draft) {
      this.saveState.set('saved');
      // Back to the step it was on, but never past one that is not complete.
      const firstBad = this.problems().findIndex((p) => p.length);
      const target = Math.min(draft.step, firstBad < 0 ? this.lastStep() : firstBad);
      this.step.set(Math.max(0, Math.min(target, this.lastStep())));
    }
  }

  /** The chosen plan must be an active one (once the plans are known). */
  private fitPlan(): void {
    if (!this.plansLoaded || !this.template()) return;
    const id = this.form.controls.planId.value;
    if (id != null && !this.plans().some((p) => p.id === id)) this.form.controls.planId.setValue(null);
    this.fitPeriod();
  }

  private fitPeriod(): void {
    const plan = this.plans().find((p) => p.id === this.form.controls.planId.value);
    const period = this.form.controls.billingPeriod;
    if (plan?.prices.length && !plan.prices.some((pp) => pp.period === period.value)) period.setValue(plan.prices[0].period);
  }

  private saveDraft(): void {
    if (this.done() || !this.template() || this.info()?.state !== 'OPEN') return;
    const v = this.form.getRawValue();
    // Never the consent (asked again each time) nor the photos (too big for the device storage).
    const draft = {
      birthDate: v.birthDate,
      sex: v.sex,
      heightCm: v.heightCm,
      weightKg: v.weightKg,
      answers: v.answers,
      measurements: v.measurements,
      planId: v.planId,
      billingPeriod: v.billingPeriod,
      step: this.step(),
    };
    try {
      localStorage.setItem(this.draftKey(), JSON.stringify(draft));
      this.saveState.set('saved');
      this.savedTick.update((n) => n + 1);
    } catch {
      this.saveState.set('error');
    }
  }

  private draftKey(): string {
    return 'adrifit_questionnaire_' + this.token.slice(0, 16);
  }

  /** Puts back what was typed on this device (only the fields of this questionnaire, with sane values). */
  private restoreDraft(): { step: number; hasPlan: boolean } | null {
    let d: Record<string, unknown>;
    try {
      const raw = localStorage.getItem(this.draftKey());
      if (!raw) return null;
      d = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
    // Drafts of the old questionnaire (before the templates) are ignored.
    if (!d || typeof d !== 'object' || Array.isArray(d) || !d['answers'] || typeof d['answers'] !== 'object') return null;
    const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const savedAnswers = d['answers'] as Record<string, unknown>;
    const savedMeasures = (d['measurements'] && typeof d['measurements'] === 'object' ? d['measurements'] : {}) as Record<string, unknown>;
    const answers: Record<string, string> = {};
    Object.keys(this.form.controls.answers.controls).forEach((k) => {
      const a = savedAnswers[k];
      if (typeof a === 'string') answers[k] = a.slice(0, ANSWER_MAX);
    });
    const measurements: Record<string, number | null> = {};
    Object.keys(this.form.controls.measurements.controls).forEach((k) => {
      const n = num(savedMeasures[k]);
      if (n !== null) measurements[k] = n;
    });
    const sex = typeof d['sex'] === 'string' && d['sex'] in SEX_LABEL ? (d['sex'] as Sex) : null;
    const period = BILLING_PERIODS.find((p) => p === d['billingPeriod']) ?? 'MONTHLY';
    const hasPlan = 'planId' in d;
    const planId = num(d['planId']);
    this.form.patchValue({
      birthDate: typeof d['birthDate'] === 'string' ? d['birthDate'].slice(0, 10) : '',
      sex,
      heightCm: num(d['heightCm']),
      weightKg: num(d['weightKg']),
      answers,
      measurements,
      billingPeriod: period,
      ...(hasPlan ? { planId: planId !== null && Number.isInteger(planId) ? planId : null } : {}),
    }, { emitEvent: false });
    const step = num(d['step']);
    return { step: step !== null && Number.isInteger(step) ? step : 0, hasPlan };
  }

  private clearDraft(): void {
    try {
      localStorage.removeItem(this.draftKey());
    } catch {
      /* nothing to clear */
    }
  }
}
