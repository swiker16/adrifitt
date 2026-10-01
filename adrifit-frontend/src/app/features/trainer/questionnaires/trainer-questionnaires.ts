import { Component, inject, signal, DoCheck } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { LeadService } from '../../../core/services/lead.service';
import { NotifyService } from '../../../core/services/notify.service';
import {
  BodyMeasure,
  QUESTIONNAIRE_TEMPLATE_LABEL,
  QuestionnaireTemplateAdmin,
  QuestionnaireTemplateId,
  QuestionnaireTemplateRequest,
  TemplateQuestion,
  TemplateSection,
} from '../../../shared/models/lead.model';
import { apiErrorMessage } from '../../../shared/utils/download';

import { drafts as draftStore } from '../../../shared/utils/drafts';
import { DraftNotice } from '../../../shared/components/draft-notice';
/** Editable copy of a questionnaire. */
interface Draft extends QuestionnaireTemplateRequest {
  sections: TemplateSection[];
}

const TYPES: [TemplateQuestion['type'], string][] = [
  ['TEXT', 'Respuesta corta'],
  ['TEXTAREA', 'Respuesta larga'],
  ['SCALE', 'Escala del 1 al 10'],
];

/** The trainer views and edits his initial questionnaires (Básico, Premium mujer, Premium hombre). */
@Component({
  selector: 'app-trainer-questionnaires',
  imports: [FormsModule, MatIconModule, DraftNotice],
  templateUrl: './trainer-questionnaires.html',
  styleUrl: './trainer-questionnaires.scss',
})
export class TrainerQuestionnaires implements DoCheck {
  private readonly leads = inject(LeadService);
  private readonly notify = inject(NotifyService);

  readonly types = TYPES;
  readonly labels = QUESTIONNAIRE_TEMPLATE_LABEL;
  readonly all = signal<QuestionnaireTemplateAdmin[]>([]);
  readonly selectedId = signal<QuestionnaireTemplateId>('BASICO');
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  draft: Draft | null = null;
  available: BodyMeasure[] = [];
  customized = false;
  private saved = '';
  /** When the questionnaire being edited was recovered from a draft. */
  readonly draftAt = signal<number | null>(null);
  private lastDraftJson = '';
  private readonly draftName = () => `questionnaire-${this.selectedId()}`;

  constructor() {
    this.leads.questionnaires().subscribe({
      next: (list) => {
        this.all.set(list);
        this.loading.set(false);
        this.open('BASICO');
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudieron cargar los cuestionarios.'));
      },
    });
  }

  get dirty(): boolean {
    return !!this.draft && JSON.stringify(this.draft) !== this.saved;
  }

  get questionCount(): number {
    return this.draft?.sections.reduce((n, s) => n + s.questions.length, 0) ?? 0;
  }

  select(id: QuestionnaireTemplateId): void {
    if (id === this.selectedId()) return;
    if (this.dirty) {
      if (!confirm('Tienes cambios sin guardar en este cuestionario. ¿Descartarlos?')) return;
      draftStore.clear(this.draftName());
    }
    this.open(id);
  }

  open(id: QuestionnaireTemplateId): void {
    const admin = this.all().find((a) => a.template.id === id);
    if (!admin) return;
    this.selectedId.set(id);
    this.load(admin);
  }

  private load(admin: QuestionnaireTemplateAdmin): void {
    const t = admin.template;
    this.available = admin.availableMeasurements;
    this.customized = admin.customized;
    this.draft = {
      title: t.title,
      subtitle: t.subtitle ?? '',
      sections: t.sections.map((s) => ({
        title: s.title,
        hint: s.hint ?? '',
        questions: s.questions.map((q) => ({ ...q, hint: q.hint ?? '' })),
      })),
      measurements: t.measurements.map((m) => m.key),
      measurementsHint: t.measurementsHint ?? '',
      photos: t.photos,
      photosHint: t.photosHint ?? '',
      closing: t.closing ?? '',
    };
    this.saved = JSON.stringify(this.draft);
    this.error.set(null);
    // Unsaved edits from a previous visit.
    const d = draftStore.load<Draft>(this.draftName());
    if (d && JSON.stringify(d.value) !== this.saved) {
      this.draft = d.value;
      this.draftAt.set(d.savedAt);
      this.lastDraftJson = JSON.stringify(d.value);
    } else {
      this.draftAt.set(null);
      this.lastDraftJson = '';
    }
  }

  /** Keeps the edits as a draft while they are not saved (checked on every change). */
  ngDoCheck(): void {
    if (!this.draft) return;
    const json = JSON.stringify(this.draft);
    if (json === this.saved) {
      if (this.lastDraftJson) {
        draftStore.clear(this.draftName());
        this.lastDraftJson = '';
      }
      return;
    }
    if (json !== this.lastDraftJson) {
      draftStore.save(this.draftName(), this.draft);
      this.lastDraftJson = json;
    }
  }

  discardRecovered(): void {
    draftStore.clear(this.draftName());
    this.open(this.selectedId());
  }

  // ── Sections and questions ──────────────────────────────────────────────

  addSection(): void {
    this.draft!.sections.push({ title: 'Nueva sección', hint: '', questions: [this.newQuestion()] });
  }

  removeSection(i: number): void {
    const s = this.draft!.sections[i];
    if (s.questions.some((q) => q.goal)) {
      this.notify.error('Esta sección tiene la pregunta del objetivo: márcala en otra pregunta antes de borrarla.');
      return;
    }
    if (!confirm(`¿Borrar la sección «${s.title}» y sus ${s.questions.length} preguntas?`)) return;
    this.draft!.sections.splice(i, 1);
  }

  moveSection(i: number, delta: number): void {
    this.move(this.draft!.sections, i, delta);
  }

  addQuestion(s: TemplateSection): void {
    s.questions.push(this.newQuestion());
  }

  removeQuestion(s: TemplateSection, i: number): void {
    if (s.questions[i].goal) {
      this.notify.error('Es la pregunta del objetivo: marca otra como objetivo antes de borrarla.');
      return;
    }
    s.questions.splice(i, 1);
  }

  moveQuestion(s: TemplateSection, i: number, delta: number): void {
    this.move(s.questions, i, delta);
  }

  /** Only one question is the client's objective. */
  setGoal(q: TemplateQuestion): void {
    this.draft!.sections.forEach((s) => s.questions.forEach((x) => (x.goal = x === q)));
  }

  toggleMeasure(key: string, on: boolean): void {
    const d = this.draft!;
    d.measurements = on ? this.available.map((m) => m.key).filter((k) => k === key || d.measurements.includes(k))
      : d.measurements.filter((k) => k !== key);
  }

  // ── Save ────────────────────────────────────────────────────────────────

  save(): void {
    const d = this.draft!;
    this.error.set(null);
    const problem = this.check(d);
    if (problem) {
      this.error.set(problem);
      return;
    }
    this.saving.set(true);
    const clean = (v: string | null) => (v?.trim() ? v.trim() : null);
    const request: QuestionnaireTemplateRequest = {
      ...d,
      title: d.title.trim(),
      subtitle: clean(d.subtitle),
      measurementsHint: clean(d.measurementsHint),
      photosHint: clean(d.photosHint),
      closing: clean(d.closing),
      sections: d.sections.map((s) => ({
        title: s.title.trim(),
        hint: clean(s.hint),
        questions: s.questions.map((q) => ({ ...q, label: q.label.trim(), hint: clean(q.hint) })),
      })),
    };
    this.leads.updateQuestionnaire(this.selectedId(), request).subscribe({
      next: (admin) => {
        this.saving.set(false);
        this.replace(admin);
        this.notify.success('Cuestionario guardado. Se usará en los próximos envíos.');
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo guardar el cuestionario.'));
      },
    });
  }

  discard(): void {
    if (!confirm('¿Descartar los cambios sin guardar?')) return;
    draftStore.clear(this.draftName());
    this.open(this.selectedId());
  }

  reset(): void {
    if (!confirm('¿Volver al cuestionario original? Se perderán tus cambios en este cuestionario.')) return;
    this.saving.set(true);
    this.leads.resetQuestionnaire(this.selectedId()).subscribe({
      next: (admin) => {
        this.saving.set(false);
        this.replace(admin);
        this.notify.success('Cuestionario original restaurado');
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo restaurar el cuestionario.'));
      },
    });
  }

  private replace(admin: QuestionnaireTemplateAdmin): void {
    draftStore.clear(`questionnaire-${admin.template.id}`);
    this.all.update((list) => list.map((a) => (a.template.id === admin.template.id ? admin : a)));
    this.load(admin);
  }

  private check(d: Draft): string | null {
    if (!d.title.trim()) return 'Ponle un título al cuestionario.';
    if (!d.sections.length) return 'El cuestionario necesita al menos una sección.';
    for (const s of d.sections) {
      if (!s.title.trim()) return 'Todas las secciones necesitan un título.';
      if (!s.questions.length) return `La sección «${s.title}» no tiene preguntas.`;
      if (s.questions.some((q) => !q.label.trim())) return `Hay una pregunta vacía en «${s.title}».`;
    }
    if (!d.sections.some((s) => s.questions.some((q) => q.goal))) return 'Marca qué pregunta es el objetivo del cliente.';
    return null;
  }

  private newQuestion(): TemplateQuestion {
    return { id: '', label: '', hint: '', type: 'TEXT', health: false, goal: false };
  }

  private move<T>(list: T[], i: number, delta: number): void {
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
  }
}
