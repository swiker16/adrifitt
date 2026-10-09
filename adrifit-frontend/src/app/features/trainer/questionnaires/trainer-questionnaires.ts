import { Component, DoCheck, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { LeadService } from '../../../core/services/lead.service';
import { NotifyService } from '../../../core/services/notify.service';
import {
  BodyMeasure,
  QUESTIONNAIRE_TEMPLATE_LABEL,
  QuestionnaireTemplateAdmin,
  QuestionnaireTemplateId,
  QuestionnaireTemplateRequest,
  Sex,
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

type QType = TemplateQuestion['type'];

const TYPES: { id: QType; short: string; long: string }[] = [
  { id: 'TEXT', short: 'Corta', long: 'Respuesta corta' },
  { id: 'TEXTAREA', short: 'Larga', long: 'Respuesta larga' },
  { id: 'SCALE', short: '1–10', long: 'Escala del 1 al 10' },
];

/** Who gets each questionnaire and how its card looks. */
const CARDS: Record<string, { icon: string; tone: string; who: string; usage: string }> = {
  BASICO: {
    icon: 'assignment',
    tone: 'info',
    who: 'Planes sin medidas',
    usage: 'Se envía a quien pide un plan sin medidas corporales.',
  },
  PREMIUM_MUJER: {
    icon: 'female',
    tone: 'brand',
    who: 'Premium, mujeres',
    usage: 'Se envía a las mujeres que piden un plan con medidas corporales (Premium).',
  },
  PREMIUM_HOMBRE: {
    icon: 'male',
    tone: 'violet',
    who: 'Premium, hombres',
    usage: 'Se envía a los hombres que piden un plan con medidas corporales (Premium).',
  },
};

/** Tabs of the trainer's library (the questionnaires live next to the routines, diets and videos). */
const LIBRARY = [
  { label: 'Rutinas', link: '/trainer/workouts' },
  { label: 'Dietas', link: '/trainer/diets' },
  { label: 'Vídeos', link: '/trainer/videos' },
  { label: 'Cuestionarios', link: '/trainer/questionnaires' },
];

/** What the editor column shows. */
type Block = { kind: 'intro' } | { kind: 'section'; s: TemplateSection } | { kind: 'measures' } | { kind: 'photos' };

/** Where the editor is (kept by position when the questionnaire is reloaded). */
interface Position {
  kind: Block['kind'];
  section: number;
  question: number;
}

/** A reason the questionnaire can't be saved, and where to fix it. */
interface Problem {
  msg: string;
  block?: Block;
  q?: TemplateQuestion;
}

/**
 * The trainer views and edits his initial questionnaires (Básico, Premium mujer, Premium hombre):
 * the three templates as cards, then the structure, the selected block and a phone preview of what
 * the client will see.
 */
@Component({
  selector: 'app-trainer-questionnaires',
  imports: [
    FormsModule,
    MatIconModule,
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    CdkScrollable,
    CdkTrapFocus,
    DraftNotice,
  ],
  templateUrl: './trainer-questionnaires.html',
  styleUrl: './trainer-questionnaires.scss',
})
export class TrainerQuestionnaires implements DoCheck {
  private readonly leads = inject(LeadService);
  private readonly notify = inject(NotifyService);

  readonly types = TYPES;
  readonly cards = CARDS;
  /** Card of a questionnaire created by the trainer. */
  private readonly ownCard = {
    icon: 'post_add',
    tone: 'success',
    who: 'Creado por ti',
    usage: 'Lo eliges al enviar el cuestionario a una solicitud.',
  };
  /** "Nuevo cuestionario" dialog. */
  readonly creating = signal(false);
  readonly createBusy = signal(false);
  readonly createError = signal<string | null>(null);
  newTitle = '';
  newCopyOf: QuestionnaireTemplateId = 'BASICO';
  readonly library = LIBRARY;
  readonly labels = QUESTIONNAIRE_TEMPLATE_LABEL;
  readonly scale = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  /** Touch: hold a moment before a section starts moving (so the list still scrolls). */
  readonly sectionDragDelay = { touch: 300, mouse: 0 };

  readonly all = signal<QuestionnaireTemplateAdmin[]>([]);
  readonly selectedId = signal<QuestionnaireTemplateId>('BASICO');
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  /** Block shown in the editor column. */
  readonly block = signal<Block>({ kind: 'intro' });
  /** Question unfolded for editing (the others are compact rows). */
  readonly openQ = signal<TemplateQuestion | null>(null);
  /** Narrow screens show either the structure or the block. */
  readonly mobileView = signal<'outline' | 'block'>('outline');
  /** Narrow screens open the phone preview over the page. */
  readonly previewOpen = signal(false);

  private readonly pvs = viewChild<ElementRef<HTMLElement>>('pvs');
  private readonly pvClose = viewChild<ElementRef<HTMLButtonElement>>('pvClose');
  private readonly outlineEl = viewChild<ElementRef<HTMLElement>>('outline');
  private readonly blockEl = viewChild<ElementRef<HTMLElement>>('blockCol');
  private previewTrigger: HTMLElement | null = null;

  draft: Draft | null = null;
  available: BodyMeasure[] = [];
  customized = false;
  /** Fixed sex of the questionnaire (null = the form asks it). */
  sex: Sex | null = null;
  private saved = '';
  /** When the questionnaire being edited was recovered from a draft. */
  readonly draftAt = signal<number | null>(null);
  private lastDraftJson = '';
  private readonly draftName = () => `questionnaire-${this.selectedId()}`;

  /** Stable ids for the fields of each section/question (labels and focus). */
  private readonly ids = new WeakMap<object, number>();
  private nextId = 1;

  constructor() {
    this.fetch();
  }

  fetch(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.leads.questionnaires().subscribe({
      next: (list) => {
        this.all.set(list);
        this.loading.set(false);
        // Back to the questionnaire that was left with unsaved edits, if any.
        const pending = list.find((a) => draftStore.load(`questionnaire-${a.template.id}`));
        const first = pending ?? list[0];
        if (first) this.open(first.template.id);
      },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar los cuestionarios.'));
      },
    });
  }

  get dirty(): boolean {
    return !!this.draft && JSON.stringify(this.draft) !== this.saved;
  }

  get questionCount(): number {
    return this.draft?.sections.reduce((n, s) => n + s.questions.length, 0) ?? 0;
  }

  card(a: QuestionnaireTemplateAdmin) {
    return CARDS[a.template.id] ?? this.ownCard;
  }

  label(a: QuestionnaireTemplateAdmin): string {
    return this.labels[a.template.id] ?? a.template.title;
  }

  get selectedBuiltIn(): boolean {
    return this.all().find((a) => a.template.id === this.selectedId())?.builtIn ?? true;
  }

  openCreate(): void {
    if (this.dirty && !confirm('Tienes cambios sin guardar en este cuestionario. ¿Descartarlos?')) return;
    this.newTitle = '';
    this.newCopyOf = this.selectedId();
    this.createError.set(null);
    this.creating.set(true);
  }

  create(): void {
    const title = this.newTitle.trim();
    if (!title) {
      this.createError.set('Ponle un título.');
      return;
    }
    this.createBusy.set(true);
    this.leads.createQuestionnaire(title, this.newCopyOf).subscribe({
      next: (admin) => {
        this.createBusy.set(false);
        this.creating.set(false);
        if (this.dirty) draftStore.clear(this.draftName());
        this.all.update((list) => [...list, admin]);
        this.open(admin.template.id);
        this.notify.success('Cuestionario creado: edítalo y guárdalo');
      },
      error: (err) => {
        this.createBusy.set(false);
        this.createError.set(apiErrorMessage(err, 'No se pudo crear el cuestionario.'));
      },
    });
  }

  remove(): void {
    const id = this.selectedId();
    const admin = this.all().find((a) => a.template.id === id);
    if (!admin || admin.builtIn) return;
    if (!confirm(`¿Eliminar «${admin.template.title}»? Las respuestas que ya te enviaron con él no se pierden.`)) return;
    this.saving.set(true);
    this.leads.deleteQuestionnaire(id).subscribe({
      next: () => {
        this.saving.set(false);
        draftStore.clear(this.draftName());
        this.all.update((list) => list.filter((a) => a.template.id !== id));
        const first = this.all()[0];
        if (first) this.open(first.template.id);
        this.notify.success('Cuestionario eliminado');
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo eliminar el cuestionario.'));
      },
    });
  }

  /** Questions of a template card (the one being edited counts the edits). */
  countOf(a: QuestionnaireTemplateAdmin): number {
    if (a.template.id === this.selectedId() && this.draft) return this.questionCount;
    return a.template.sections.reduce((n, s) => n + s.questions.length, 0);
  }

  uid(o: object): number {
    let id = this.ids.get(o);
    if (!id) {
      id = this.nextId++;
      this.ids.set(o, id);
    }
    return id;
  }

  select(id: QuestionnaireTemplateId): void {
    if (id === this.selectedId()) return;
    if (this.dirty) {
      if (!confirm('Tienes cambios sin guardar en este cuestionario. ¿Descartarlos?')) return;
      draftStore.clear(this.draftName());
    }
    this.open(id);
  }

  open(id: QuestionnaireTemplateId, keep: Position | null = null): void {
    const admin = this.all().find((a) => a.template.id === id);
    if (!admin) return;
    if (id !== this.selectedId()) {
      this.mobileView.set('outline');
      this.previewOpen.set(false);
    }
    this.selectedId.set(id);
    this.load(admin, keep);
    // Phones: the template cards scroll sideways, keep the selected one in view.
    setTimeout(() => document.querySelector('.tp.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }

  private load(admin: QuestionnaireTemplateAdmin, keep: Position | null = null): void {
    const t = admin.template;
    this.available = admin.availableMeasurements;
    this.customized = admin.customized;
    this.sex = t.sex;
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
    this.reselect(keep);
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
    this.open(this.selectedId(), this.position());
  }

  // ── Navigation inside the editor ────────────────────────────────────────

  sec(): TemplateSection | null {
    const b = this.block();
    return b.kind === 'section' ? b.s : null;
  }

  isSec(s: TemplateSection): boolean {
    return this.sec() === s;
  }

  show(b: Block): void {
    this.block.set(b);
    this.openQ.set(null);
    this.mobileView.set('block');
    setTimeout(() => {
      const box = this.pvs()?.nativeElement;
      if (box) box.scrollTop = 0;
      this.revealBlock();
    });
  }

  backToOutline(): void {
    this.mobileView.set('outline');
    setTimeout(() => {
      const el = this.outlineEl()?.nativeElement;
      if (el && this.scrolledPast(el)) el.scrollIntoView({ block: 'start' });
    });
  }

  /** One column (phones): bring the block to the top when it replaces the structure. */
  private revealBlock(): void {
    const outline = this.outlineEl()?.nativeElement;
    const block = this.blockEl()?.nativeElement;
    if (!outline || !block || getComputedStyle(outline).display !== 'none') return;
    if (this.scrolledPast(block)) block.scrollIntoView({ block: 'start' });
  }

  /** The top of the element is above the visible part of the page (it scrolls inside .main). */
  private scrolledPast(el: HTMLElement): boolean {
    const top = el.closest('.main')?.getBoundingClientRect().top ?? 0;
    return el.getBoundingClientRect().top < top;
  }

  toggleQ(q: TemplateQuestion): void {
    this.openQ.set(this.openQ() === q ? null : q);
    this.scrollPreview();
  }

  private openAndFocus(q: TemplateQuestion): void {
    this.openQ.set(q);
    setTimeout(() => {
      document.getElementById('ql-' + this.uid(q))?.focus();
      this.scrollPreview();
    });
  }

  private position(): Position {
    const s = this.sec();
    const q = this.openQ();
    return {
      kind: this.block().kind,
      section: s && this.draft ? this.draft.sections.indexOf(s) : -1,
      question: s && q ? s.questions.indexOf(q) : -1,
    };
  }

  /** After (re)loading: the same place by position, or the first section. */
  private reselect(p: Position | null): void {
    const d = this.draft!;
    this.openQ.set(null);
    if (p?.kind === 'section' && d.sections.length) {
      const s = d.sections[Math.min(Math.max(p.section, 0), d.sections.length - 1)];
      this.block.set({ kind: 'section', s });
      if (p.question >= 0 && s.questions[p.question]) this.openQ.set(s.questions[p.question]);
    } else if (p && p.kind !== 'section' && (p.kind !== 'measures' || this.available.length)) {
      this.block.set({ kind: p.kind } as Block);
    } else {
      this.block.set(d.sections.length ? { kind: 'section', s: d.sections[0] } : { kind: 'intro' });
    }
  }

  // ── Sections and questions ──────────────────────────────────────────────

  addSection(): void {
    const s: TemplateSection = { title: 'Nueva sección', hint: '', questions: [this.newQuestion()] };
    this.draft!.sections.push(s);
    this.show({ kind: 'section', s });
    setTimeout(() => {
      const input = document.getElementById('st-' + this.uid(s)) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    });
  }

  removeSection(i: number): void {
    const d = this.draft!;
    const s = d.sections[i];
    if (s.questions.some((q) => q.goal)) {
      this.notify.error('Esta sección tiene la pregunta del objetivo: márcala en otra pregunta antes de borrarla.');
      return;
    }
    if (!confirm(`¿Borrar la sección «${s.title}» y sus ${s.questions.length} preguntas?`)) return;
    d.sections.splice(i, 1);
    const next = d.sections[i] ?? d.sections[i - 1];
    this.block.set(next ? { kind: 'section', s: next } : { kind: 'intro' });
    this.openQ.set(null);
  }

  moveSection(i: number, delta: number): void {
    this.move(this.draft!.sections, i, delta);
  }

  dropSection(e: CdkDragDrop<TemplateSection[]>): void {
    moveItemInArray(this.draft!.sections, e.previousIndex, e.currentIndex);
  }

  addQuestion(s: TemplateSection): void {
    const q = this.newQuestion();
    s.questions.push(q);
    this.openAndFocus(q);
  }

  duplicateQuestion(s: TemplateSection, i: number): void {
    const copy: TemplateQuestion = { ...s.questions[i], id: '', goal: false };
    s.questions.splice(i + 1, 0, copy);
    this.openAndFocus(copy);
  }

  removeQuestion(s: TemplateSection, i: number): void {
    const q = s.questions[i];
    if (q.goal) {
      this.notify.error('Es la pregunta del objetivo: marca otra como objetivo antes de borrarla.');
      return;
    }
    if (q.label.trim() && !confirm(`¿Borrar la pregunta «${q.label.trim()}»?`)) return;
    s.questions.splice(i, 1);
    if (this.openQ() === q) this.openQ.set(null);
  }

  moveQuestion(s: TemplateSection, i: number, delta: number): void {
    this.move(s.questions, i, delta);
    this.scrollPreview();
  }

  dropQuestion(s: TemplateSection, e: CdkDragDrop<TemplateQuestion[]>): void {
    moveItemInArray(s.questions, e.previousIndex, e.currentIndex);
  }

  /** Only one question is the client's objective. */
  setGoal(q: TemplateQuestion): void {
    this.draft!.sections.forEach((s) => s.questions.forEach((x) => (x.goal = x === q)));
  }

  toggleGoal(q: TemplateQuestion, on: boolean): void {
    if (on) this.setGoal(q);
    else q.goal = false;
  }

  typeShort(t: QType): string {
    return TYPES.find((x) => x.id === t)?.short ?? t;
  }

  toggleMeasure(key: string, on: boolean): void {
    const d = this.draft!;
    d.measurements = on
      ? this.available.map((m) => m.key).filter((k) => k === key || d.measurements.includes(k))
      : d.measurements.filter((k) => k !== key);
  }

  measure(key: string): BodyMeasure | undefined {
    return this.available.find((m) => m.key === key);
  }

  // ── Phone preview ───────────────────────────────────────────────────────

  /** Steps of the public form: personal data, measurements (if any), one per section, the last one. */
  get stepTotal(): number {
    const d = this.draft;
    return d ? 2 + (d.measurements.length ? 1 : 0) + d.sections.length : 0;
  }

  /** The steps of the public form in order, as editor blocks (measurements only when some are asked). */
  private previewSteps(): Block[] {
    const d = this.draft;
    if (!d) return [];
    return [
      { kind: 'intro' },
      ...(d.measurements.length ? [{ kind: 'measures' } as Block] : []),
      ...d.sections.map((s) => ({ kind: 'section', s }) as Block),
      { kind: 'photos' },
    ];
  }

  /** "Siguiente" / "Atrás" of the phone preview: moves through the form like the client (the editor follows). */
  previewGo(dir: 1 | -1): void {
    const steps = this.previewSteps();
    const b = this.block();
    const i = steps.findIndex((x) => x.kind === b.kind && (x.kind !== 'section' || (b.kind === 'section' && x.s === b.s)));
    const next = steps[Math.min(steps.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))];
    if (!next || next === steps[i]) return;
    this.block.set(next);
    this.openQ.set(null);
    setTimeout(() => {
      const box = this.pvs()?.nativeElement;
      if (box) box.scrollTop = 0;
    });
  }

  /** Step of the public form the selected block is. */
  stepOf(): number {
    const d = this.draft!;
    const b = this.block();
    switch (b.kind) {
      case 'intro':
        return 1;
      case 'measures':
        return 2;
      case 'section':
        return 2 + (d.measurements.length ? 1 : 0) + Math.max(0, d.sections.indexOf(b.s));
      default:
        return this.stepTotal;
    }
  }

  openPreview(ev: Event): void {
    this.previewTrigger = ev.currentTarget as HTMLElement;
    this.previewOpen.set(true);
    setTimeout(() => {
      this.pvClose()?.nativeElement.focus();
      this.scrollPreview();
    });
  }

  closePreview(): void {
    if (!this.previewOpen()) return;
    this.previewOpen.set(false);
    this.previewTrigger?.focus();
    this.previewTrigger = null;
  }

  onPreviewBackdrop(ev: MouseEvent): void {
    if (this.previewOpen() && ev.target === ev.currentTarget) this.closePreview();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closePreview();
  }

  /** Keeps the question being edited in view inside the preview. */
  private scrollPreview(): void {
    setTimeout(() => {
      const box = this.pvs()?.nativeElement;
      const el = box?.querySelector<HTMLElement>('.hl');
      if (!box || !el) return;
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < b.top + 8 || r.bottom > b.bottom - 8) box.scrollTop += r.top - b.top - 48;
    });
  }

  // ── Save ────────────────────────────────────────────────────────────────

  save(): void {
    const d = this.draft!;
    this.error.set(null);
    const problem = this.check(d);
    if (problem) {
      this.error.set(problem.msg);
      if (problem.block) {
        this.show(problem.block);
        if (problem.q) this.openAndFocus(problem.q);
      }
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
    this.open(this.selectedId(), this.position());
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
    const keep = this.position();
    draftStore.clear(`questionnaire-${admin.template.id}`);
    this.all.update((list) => list.map((a) => (a.template.id === admin.template.id ? admin : a)));
    if (admin.template.id === this.selectedId()) this.load(admin, keep);
  }

  /** Same rules as the server: no empty section or question, and exactly one objective question. */
  private check(d: Draft): Problem | null {
    if (!d.title.trim()) return { msg: 'Ponle un título al cuestionario.', block: { kind: 'intro' } };
    if (!d.sections.length) return { msg: 'El cuestionario necesita al menos una sección.' };
    for (const s of d.sections) {
      const block: Block = { kind: 'section', s };
      if (!s.title.trim()) return { msg: 'Todas las secciones necesitan un título.', block };
      if (!s.questions.length) return { msg: `La sección «${s.title.trim()}» no tiene preguntas.`, block };
      const empty = s.questions.find((q) => !q.label.trim());
      if (empty) return { msg: `Hay una pregunta vacía en «${s.title.trim()}».`, block, q: empty };
    }
    const goals = d.sections.flatMap((s) => s.questions.filter((q) => q.goal).map((q) => ({ s, q })));
    if (!goals.length) {
      return { msg: 'Marca qué pregunta es el objetivo del cliente («Es su objetivo»).' };
    }
    if (goals.length > 1) {
      return {
        msg: 'Solo una pregunta puede ser el objetivo del cliente.',
        block: { kind: 'section', s: goals[1].s },
        q: goals[1].q,
      };
    }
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
