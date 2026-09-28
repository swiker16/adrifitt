import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NotifyService } from '../../core/services/notify.service';
import { MatIconModule } from '@angular/material/icon';
import { DecimalPipe } from '@angular/common';
import { LeadService } from '../../core/services/lead.service';
import { PlanService } from '../../core/services/plan.service';
import {
  Questionnaire,
  QuestionnaireInfo,
  QuestionnaireTemplate,
  SEX_LABEL,
  Sex,
  TemplateSection,
} from '../../shared/models/lead.model';
import { BILLING_PERIOD_LABEL, BillingPeriod, Plan } from '../../shared/models/plan.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { compressImage, UnsupportedImageError } from '../../shared/utils/image-compress';
import { PublicFrame } from './public-frame';

/** A step of the form: personal data, measurements, one per template section, and the last one. */
type Step =
  | { kind: 'personal'; title: string }
  | { kind: 'measures'; title: string }
  | { kind: 'section'; title: string; section: TemplateSection }
  | { kind: 'final'; title: string };

interface Draft {
  birthDate?: string;
  sex?: Sex | null;
  heightCm?: number | null;
  weightKg?: number | null;
  answers: Record<string, string>;
  measurements: Record<string, number | null>;
  planId?: number | null;
  billingPeriod?: BillingPeriod | null;
  healthConsent: boolean;
}

const MAX_PHOTOS = 6;

/**
 * The trainer's initial questionnaire (public link with a personal token). Which one (Básico,
 * Premium mujer, Premium hombre) comes from the server with the link.
 */
@Component({
  selector: 'app-questionnaire-page',
  imports: [FormsModule, RouterLink, MatIconModule, DecimalPipe, PublicFrame],
  templateUrl: './questionnaire-page.html',
  styleUrl: './questionnaire-page.scss',
})
export class QuestionnairePage implements OnInit, OnDestroy {
  private readonly leads = inject(LeadService);
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);

  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly sexOptions = Object.entries(SEX_LABEL) as [Sex, string][];
  readonly scale = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly maxPhotos = MAX_PHOTOS;
  readonly token = this.route.snapshot.paramMap.get('token') ?? '';

  readonly info = signal<QuestionnaireInfo | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly plans = signal<Plan[]>([]);
  readonly step = signal(0);
  readonly errors = signal<string[]>([]);
  readonly sending = signal(false);
  readonly done = signal(false);
  readonly photos = signal<{ file: File; url: string }[]>([]);
  readonly preparing = signal(false);

  readonly template = computed<QuestionnaireTemplate | null>(() => this.info()?.template ?? null);
  readonly steps = computed<Step[]>(() => {
    const t = this.template();
    if (!t) return [];
    const steps: Step[] = [{ kind: 'personal', title: 'Datos personales' }];
    if (t.measurements.length) steps.push({ kind: 'measures', title: 'Medidas iniciales (cm)' });
    t.sections.forEach((s) => steps.push({ kind: 'section', title: s.title, section: s }));
    steps.push({ kind: 'final', title: t.photos ? 'Fotos y plan' : 'Tu plan' });
    return steps;
  });
  readonly current = computed<Step | undefined>(() => this.steps()[this.step()]);
  readonly progress = computed(() => Math.round(((this.step() + 1) / Math.max(1, this.steps().length)) * 100));

  q: Draft = { answers: {}, measurements: {}, healthConsent: false, billingPeriod: 'MONTHLY' };

  ngOnInit(): void {
    this.leads.questionnaireInfo(this.token).subscribe({
      next: (info) => {
        this.info.set(info);
        if (info.state === 'OPEN') {
          this.restoreDraft();
          if (!this.q.planId && info.preferredPlanId) this.q.planId = info.preferredPlanId;
        }
      },
      error: (err) => this.loadError.set(apiErrorMessage(err, 'No se pudo abrir el cuestionario. Revisa tu conexión.')),
    });
    this.planService.findAll(true).subscribe({
      next: (p) => this.plans.set(p),
      error: (err) => this.notify.error(err, 'No se pudieron cargar los planes. Puedes enviar el cuestionario igualmente.'),
    });
  }

  ngOnDestroy(): void {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
  }

  selectedPlan(): Plan | undefined {
    return this.plans().find((p) => p.id === this.q.planId);
  }

  periodsOf(plan: Plan | undefined): { period: BillingPeriod; price: number; savingPercent: number }[] {
    return plan?.prices ?? [];
  }

  fullName(): string {
    const i = this.info();
    return [i?.firstName, i?.lastName].filter(Boolean).join(' ');
  }

  isScale(id: string, n: number): boolean {
    return this.q.answers[id] === String(n);
  }

  setScale(id: string, n: number): void {
    this.q.answers[id] = String(n);
    this.saveDraft();
  }

  next(): void {
    const problems = this.validate(this.step());
    this.errors.set(problems);
    if (problems.length) return;
    this.saveDraft();
    this.step.update((s) => Math.min(s + 1, this.steps().length - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  back(): void {
    this.errors.set([]);
    this.step.update((s) => Math.max(s - 1, 0));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Photos ──────────────────────────────────────────────────────────────

  async onPhotos(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const room = MAX_PHOTOS - this.photos().length;
    if (!files.length) return;
    this.preparing.set(true);
    const problems: string[] = [];
    for (const f of files.slice(0, room)) {
      try {
        const small = await compressImage(f);
        this.photos.update((list) => [...list, { file: small, url: URL.createObjectURL(small) }]);
      } catch (e) {
        problems.push(e instanceof UnsupportedImageError ? e.message : `No se pudo leer «${f.name}».`);
      }
    }
    if (files.length > room) problems.push(`Como máximo ${MAX_PHOTOS} fotos.`);
    this.preparing.set(false);
    this.errors.set(problems);
  }

  removePhoto(i: number): void {
    const p = this.photos()[i];
    if (p) URL.revokeObjectURL(p.url);
    this.photos.update((list) => list.filter((_, k) => k !== i));
  }

  // ── Submit ──────────────────────────────────────────────────────────────

  submit(): void {
    for (let i = 0; i < this.steps().length; i++) {
      const problems = this.validate(i);
      if (problems.length) {
        this.step.set(i);
        this.errors.set(problems);
        return;
      }
    }
    const t = this.template()!;
    const measurements: Record<string, number> = {};
    t.measurements.forEach((m) => {
      const v = this.q.measurements[m.key];
      if (v != null) measurements[m.key] = Number(v);
    });
    const answers: Record<string, string> = {};
    Object.entries(this.q.answers).forEach(([k, v]) => {
      if (v != null && String(v).trim()) answers[k] = String(v).trim();
    });
    const payload: Questionnaire = {
      birthDate: this.q.birthDate!,
      sex: t.sex ?? this.q.sex ?? null,
      heightCm: Number(this.q.heightCm),
      weightKg: Number(this.q.weightKg),
      answers,
      measurements,
      planId: this.q.planId ?? null,
      billingPeriod: this.q.planId ? this.q.billingPeriod ?? 'MONTHLY' : null,
      healthConsent: this.q.healthConsent,
    };
    this.sending.set(true);
    this.errors.set([]);
    this.leads.submitQuestionnaire(this.token, payload, this.photos().map((p) => p.file)).subscribe({
      next: () => {
        this.sending.set(false);
        this.done.set(true);
        this.clearDraft();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      error: (err) => {
        this.sending.set(false);
        this.errors.set([apiErrorMessage(err, err?.status === 413
          ? 'Las fotos ocupan demasiado. Quita alguna e inténtalo de nuevo.'
          : 'No se pudo enviar el cuestionario. Inténtalo de nuevo.')]);
      },
    });
  }

  /** Errors shrink as soon as the person fixes each answer. */
  revalidate(): void {
    if (this.errors().length) this.errors.set(this.validate(this.step()));
  }

  saveDraft(): void {
    this.revalidate();
    try {
      localStorage.setItem(this.draftKey(), JSON.stringify({ ...this.q, healthConsent: false }));
    } catch {
      /* storage unavailable */
    }
  }

  private validate(index: number): string[] {
    const step = this.steps()[index];
    const t = this.template();
    const q = this.q;
    const e: string[] = [];
    if (!step || !t) return e;
    if (step.kind === 'personal') {
      if (!q.birthDate) e.push('Indica tu fecha de nacimiento.');
      if (!t.sex && !q.sex) e.push('Indica tu sexo.');
      if (!q.heightCm || q.heightCm < 100 || q.heightCm > 250) e.push('Indica tu altura en cm (100-250).');
      if (!q.weightKg || q.weightKg < 30 || q.weightKg > 300) e.push('Indica tu peso en kg (30-300).');
    } else if (step.kind === 'measures') {
      for (const m of t.measurements) {
        const v = q.measurements[m.key];
        if (v == null || !(v >= 15 && v <= 250)) e.push(`Indica «${m.label}» en cm.`);
      }
    } else if (step.kind === 'section') {
      for (const question of step.section.questions) {
        if (question.goal && !q.answers[question.id]?.trim()) e.push('Cuéntanos tu objetivo.');
      }
    } else if (!q.healthConsent) {
      e.push('Necesitamos tu consentimiento para tratar tus datos de salud.');
    }
    return e;
  }

  private draftKey(): string {
    return 'adrifit_questionnaire_' + this.token.slice(0, 16);
  }

  private restoreDraft(): void {
    try {
      const raw = localStorage.getItem(this.draftKey());
      if (!raw) return;
      const saved = JSON.parse(raw);
      // Drafts of the old questionnaire (before the templates) are ignored.
      if (saved && typeof saved.answers === 'object') {
        this.q = { ...this.q, ...saved, answers: { ...saved.answers }, measurements: { ...(saved.measurements ?? {}) }, healthConsent: false };
      }
    } catch {
      /* ignore */
    }
  }

  private clearDraft(): void {
    try {
      localStorage.removeItem(this.draftKey());
    } catch {
      /* ignore */
    }
  }
}
