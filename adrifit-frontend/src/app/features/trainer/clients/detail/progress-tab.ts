import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { AnalysisService } from '../../../../core/services/analysis.service';
import { PhotoService } from '../../../../core/services/photo.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { ClientAnalysis } from '../../../../shared/models/analysis.model';
import { PhotoPose, POSE_LABEL, ProgressPhoto } from '../../../../shared/models/photo.model';
import { WeeklyReport } from '../../../../shared/models/report.model';
import { LineChart } from '../../../../shared/components/line-chart';
import { SecureImg } from '../../../../shared/components/secure-img';
import { openBlob, saveBlob } from '../../../../shared/utils/download';
import { savedAgo } from '../../../../shared/utils/drafts';
import { ClientDetailStore, ProgressView } from './client-detail.store';
import { revealOnRequest } from './reveal';
import { WeightSpark } from './weight-spark';
import {
  FeedbackTemplate, DEFAULT_TEMPLATES, MAX_TEMPLATES, insertAt, loadTemplates, saveTemplates, templateText,
} from './feedback-templates';
import { MeasureRow, dayOf, initialPhotoFor, measureRows, num, orderedPhotos, shortDay, signed } from './client-file.utils';

interface PhotoGroup {
  date: string;
  photos: ProgressPhoto[];
}

/** Pose names of the review (mockup 06: "Frente · Perfil · Espalda"). */
const POSE_NAME: Record<PhotoPose, string> = { FRONT: 'Frente', SIDE: 'Perfil', BACK: 'Espalda', OTHER: 'Otra' };

/**
 * "Progreso" tab of the client's file: the check-in review in one view (photos of the start and now by
 * pose, weight line, measurements and the feedback with templates and "Enviar y siguiente"), and below it
 * the evolution, every check-in, the photo gallery and the blood tests.
 */
@Component({
  selector: 'app-client-progress-tab',
  imports: [DatePipe, DecimalPipe, RouterLink, FormsModule, MatIconModule, A11yModule, LineChart, SecureImg, WeightSpark],
  templateUrl: './progress-tab.html',
  styleUrl: './progress-tab.scss',
})
export class ProgressTab {
  readonly s = inject(ClientDetailStore);
  private readonly analysisService = inject(AnalysisService);
  private readonly photoService = inject(PhotoService);
  private readonly notify = inject(NotifyService);

  readonly poseLabel = POSE_LABEL;
  readonly poseName = POSE_NAME;
  readonly maxTemplates = MAX_TEMPLATES;
  private readonly feedbackBox = viewChild<ElementRef<HTMLTextAreaElement>>('fb');

  /** Ticks every few seconds for "Borrador guardado · hace 4 s". */
  private readonly now = signal(Date.now());

  readonly templates = signal<FeedbackTemplate[]>(loadTemplates());
  /** Copy of the templates being edited in the dialog (null = closed). */
  readonly tplEdit = signal<FeedbackTemplate[] | null>(null);

  readonly views = computed<{ key: ProgressView; label: string; count: number | null }[]>(() => [
    { key: 'evolucion', label: 'Evolución', count: null },
    { key: 'seguimientos', label: 'Seguimientos', count: this.s.reports().length },
    { key: 'fotos', label: 'Fotos', count: this.s.photos().length },
    { key: 'analiticas', label: 'Analíticas', count: this.s.clientAnalyses().length },
  ]);

  // ── Review of the check-in ──

  readonly review = computed(() => {
    const r = this.s.reviewReport();
    if (!r) return null;
    const photos = orderedPhotos(r.photos ?? []);
    const index = Math.min(this.s.photoIndex(), Math.max(photos.length - 1, 0));
    const current = (photos[index] as ProgressPhoto | undefined) ?? null;
    const delta = this.s.wDeltas().get(r.id);
    const facts: string[] = [`Enviado ${this.sentWhen(r.createdAt)}`];
    if (photos.length) facts.push(`${photos.length} ${photos.length === 1 ? 'foto' : 'fotos'}`);
    facts.push(`${num(r.weight)} kg${delta != null && delta !== 0 ? ` (${signed(delta)} kg)` : ''}`);
    if (r.energyLevel != null) facts.push(`energía ${r.energyLevel}/10`);
    if (r.dietAdherence != null) facts.push(`dieta ${r.dietAdherence} %`);
    if (r.trainingAdherence != null) facts.push(`entreno ${r.trainingAdherence} %`);
    return {
      report: r,
      number: this.s.reportNumber().get(r.id) ?? 1,
      facts: facts.join(' · '),
      photos,
      index,
      current,
      poses: [...new Set(photos.map((p) => p.pose))],
      pending: !r.coachFeedback?.trim(),
    };
  });

  /** Photo of the start with the same pose as the current one. */
  readonly initial = computed(() => {
    const rv = this.review();
    if (!rv?.current) return null;
    const photo = initialPhotoFor(rv.current, rv.index, this.s.photos(), this.s.reportsAsc(), rv.report.id);
    if (!photo) return null;
    const report = photo.reportId !== null ? this.s.reports().find((x) => x.id === photo.reportId) : undefined;
    const label = report ? `${this.day(report.createdAt)} · ${num(report.weight)} kg` : this.day(photo.takenOn);
    return { photo, label, date: report?.createdAt ?? photo.takenOn };
  });

  readonly currentLabel = computed(() => {
    const rv = this.review();
    if (!rv) return '';
    const when = dayOf(rv.report.createdAt) === dayOf(new Date().toISOString()) ? 'Hoy' : this.day(rv.report.createdAt);
    return `${when} · ${num(rv.report.weight)} kg`;
  });

  readonly weights = computed(() => this.s.reportsAsc().map((r) => r.weight));
  readonly weightLine = computed(() => {
    const list = this.s.reportsAsc();
    if (list.length < 2) return null;
    const total = list[list.length - 1].weight - list[0].weight;
    const freq = this.s.subscription()?.plan?.reviewFrequencyDays ?? 7;
    const label = freq === 7 ? `${list.length} semanas` : `${list.length} seguimientos`;
    return { label, total: `${signed(total)} kg` };
  });

  readonly measures = computed<MeasureRow[]>(() => {
    const r = this.review()?.report;
    return r ? measureRows(r, this.s.reportsAsc()) : [];
  });

  /** Strength row of the measurements card: the exercise logged most often, its estimated 1RM. */
  readonly strength = computed(() => {
    const list = this.s.exerciseProgress().filter((e) => e.points.length > 0);
    if (!list.length) return null;
    const best = [...list].sort((a, b) => b.points.length - a.points.length)[0];
    const pts = [...best.points].sort((a, b) => a.date.localeCompare(b.date));
    const last = pts[pts.length - 1].estimatedOneRepMaxKg;
    const first = pts[0].estimatedOneRepMaxKg;
    if (last == null) return null;
    return {
      label: `${best.exerciseName} (máx. estimado)`,
      value: `${num(last)} kg`,
      delta: pts.length > 1 && first != null && Math.round((last - first) * 10) !== 0 ? signed(last - first) : null,
      up: first != null && last > first,
    };
  });

  /** Rows shown before "Ver las N medidas". */
  readonly measuresShown = 4;
  readonly allMeasures = signal(false);
  /** The waist first (the one the mockup compares), then the rest in the plan's order. */
  readonly visibleMeasures = computed(() => {
    const list = [...this.measures()].sort((a, b) => Number(/cintura/i.test(b.label)) - Number(/cintura/i.test(a.label)));
    return this.allMeasures() || list.length <= this.measuresShown + 1 ? list : list.slice(0, this.measuresShown);
  });

  /** "vs. 16 jul" when every change is against the same check-in, "vs. el inicio" otherwise. */
  readonly measuresSince = computed(() => {
    const ids = new Set(this.measures().map((m) => m.fromId).filter((id): id is number => id !== null));
    if (ids.size === 0) return '';
    if (ids.size > 1) return 'vs. el inicio';
    const from = this.s.reports().find((r) => r.id === [...ids][0]);
    return from ? `vs. ${this.day(from.createdAt)}` : '';
  });

  readonly editing = computed(() => {
    const r = this.review()?.report;
    return !!r && (!r.coachFeedback?.trim() || this.s.editingFeedback().has(r.id));
  });

  readonly draftStatus = computed(() => {
    const at = this.s.draftSavedAt();
    const r = this.review()?.report;
    if (!at || !r || !this.s.feedbackDrafts()[r.id]) return null;
    return `Borrador guardado en este equipo · ${savedAgo(at, this.now())}`;
  });

  // ── Gallery ──

  readonly photoGroups = computed<PhotoGroup[]>(() => {
    const groups: PhotoGroup[] = [];
    const sorted = [...this.s.photos()].sort((a, b) => b.takenOn.localeCompare(a.takenOn));
    for (const p of sorted) {
      const last = groups[groups.length - 1];
      if (last && last.date === p.takenOn) last.photos.push(p);
      else groups.push({ date: p.takenOn, photos: [p] });
    }
    return groups;
  });

  private autosaveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    revealOnRequest(inject(ElementRef));
    const tick = setInterval(() => this.now.set(Date.now()), 5000);
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      clearInterval(tick);
      // Leaving the tab with a draft typed: keep it.
      if (this.autosaveTimer) { clearTimeout(this.autosaveTimer); this.s.saveDrafts(); }
    });
    // Another check-in under review: first photo.
    effect(() => {
      this.s.reviewReport();
      untracked(() => this.s.photoIndex.set(Math.min(this.s.photoIndex(), Math.max((this.s.reviewReport()?.photos?.length ?? 1) - 1, 0))));
    });
  }

  day(iso: string): string {
    return shortDay(iso, this.s.today);
  }

  /** "hoy 08:12", "ayer 19:40", "el 3 oct". */
  sentWhen(iso: string): string {
    const d = new Date(iso);
    const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return `hoy ${time}`;
    if (d.toDateString() === yesterday.toDateString()) return `ayer ${time}`;
    return `el ${this.day(iso)}`;
  }

  // ── Photos of the review ──────────────────────────────────────────────

  pickPose(pose: PhotoPose): void {
    const rv = this.review();
    if (!rv) return;
    const i = rv.photos.findIndex((p) => p.pose === pose);
    if (i >= 0) this.s.photoIndex.set(i);
  }

  openCurrent(): void {
    const rv = this.review();
    if (rv?.photos.length) this.s.openPhotos(rv.photos, rv.index, rv.report.createdAt);
  }

  openInitial(): void {
    const ini = this.initial();
    if (ini) this.s.openPhotos([ini.photo], 0, ini.date);
  }

  onDotsKey(event: KeyboardEvent): void {
    const rv = this.review();
    if (!rv || rv.photos.length < 2) return;
    const n = rv.photos.length;
    let next = -1;
    if (event.key === 'ArrowRight') next = (rv.index + 1) % n;
    else if (event.key === 'ArrowLeft') next = (rv.index - 1 + n) % n;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = n - 1;
    if (next < 0) return;
    event.preventDefault();
    this.s.photoIndex.set(next);
    setTimeout(() => (event.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLElement>('button')[next]?.focus());
  }

  // ── Feedback ──────────────────────────────────────────────────────────

  onFeedbackInput(r: WeeklyReport, value: string): void {
    this.s.setDraft(r.id, value);
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => { this.autosaveTimer = undefined; this.s.saveDrafts(); }, 800);
  }

  saveDraft(): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = undefined;
    if (!this.s.saveDrafts()) this.notify.error('No se pudo guardar el borrador en este equipo (almacenamiento lleno o bloqueado).');
  }

  insertTemplate(r: WeeklyReport, t: FeedbackTemplate): void {
    const box = this.feedbackBox()?.nativeElement;
    const text = this.s.draftOf(r);
    const start = box && document.activeElement === box ? box.selectionStart : text.length;
    const end = box && document.activeElement === box ? box.selectionEnd : text.length;
    const piece = templateText(t, this.s.client()?.firstName);
    const result = insertAt(text, piece, start, end);
    this.onFeedbackInput(r, result.text);
    setTimeout(() => {
      const el = this.feedbackBox()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(result.caret, result.caret);
    });
  }

  editFeedback(r: WeeklyReport): void {
    this.s.editingFeedback.update((set) => new Set(set).add(r.id));
    this.s.setDraft(r.id, this.s.feedbackDrafts()[r.id] ?? r.coachFeedback ?? '');
    setTimeout(() => this.feedbackBox()?.nativeElement.focus());
  }

  cancelEdit(r: WeeklyReport): void {
    this.s.editingFeedback.update((set) => { const n = new Set(set); n.delete(r.id); return n; });
    this.s.dropDraft(r.id);
    this.s.feedbackError.set(null);
  }

  send(r: WeeklyReport): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = undefined;
    const pending = !r.coachFeedback?.trim();
    this.s.sendFeedback(r, pending && !!this.s.nextPending());
  }

  // ── Templates dialog ──────────────────────────────────────────────────

  openTemplates(): void {
    this.tplEdit.set(this.templates().map((t) => ({ ...t })));
  }

  addTemplate(): void {
    this.tplEdit.update((list) => (list && list.length < MAX_TEMPLATES ? [...list, { label: '', text: '' }] : list));
  }

  removeTemplate(i: number): void {
    this.tplEdit.update((list) => (list ? list.filter((_, k) => k !== i) : list));
  }

  restoreTemplates(): void {
    this.tplEdit.set(DEFAULT_TEMPLATES.map((t) => ({ ...t })));
  }

  saveTemplateList(): void {
    const list = (this.tplEdit() ?? [])
      .map((t) => ({ label: t.label.trim(), text: t.text.trim() }))
      .filter((t) => t.label && t.text);
    if (!saveTemplates(list)) {
      this.notify.error('No se pudieron guardar las plantillas en este equipo.');
      return;
    }
    this.templates.set(list);
    this.tplEdit.set(null);
    this.notify.success('Plantillas guardadas en este equipo.');
  }

  // ── Blood tests ───────────────────────────────────────────────────────

  openAnalysis(a: ClientAnalysis): void {
    this.analysisService.downloadContent(a.id, 'inline', 'trainer').subscribe({
      next: (blob) => openBlob(blob),
      error: (err) => this.notify.error(err, 'No se pudo abrir la analítica.'),
    });
  }

  downloadAnalysis(a: ClientAnalysis): void {
    this.analysisService.downloadContent(a.id, 'attachment', 'trainer').subscribe({
      next: (blob) => saveBlob(blob, a.originalFileName || `analitica-${a.id}.pdf`),
      error: (err) => this.notify.error(err, 'No se pudo descargar la analítica.'),
    });
  }

  submitReview(analysisId: number): void {
    this.s.savingReview.set(true);
    this.analysisService.review(analysisId, { trainerInternalNote: this.s.reviewNote() || undefined }).subscribe({
      next: (updated) => {
        this.s.clientAnalyses.update(list => list.map(a => a.id === analysisId ? updated : a));
        this.s.reviewingAnalysis.set(null);
        this.s.reviewNote.set('');
        this.s.savingReview.set(false);
        this.notify.success('Analítica marcada como revisada.');
      },
      error: (err) => {
        this.s.savingReview.set(false);
        this.notify.error(err, 'No se pudo marcar como revisada.');
      },
    });
  }

  // ── Photo comments ────────────────────────────────────────────────────

  commentDraft(id: number): string {
    return this.s.commentDrafts()[id] ?? '';
  }

  setCommentDraft(id: number, value: string): void {
    this.s.commentDrafts.update((d) => ({ ...d, [id]: value }));
  }

  commentChanged(photo: ProgressPhoto): boolean {
    return (this.s.commentDrafts()[photo.id] ?? '').trim() !== (photo.trainerComment ?? '').trim();
  }

  saveComment(photo: ProgressPhoto): void {
    const comment = (this.s.commentDrafts()[photo.id] ?? '').trim();
    this.s.savingCommentId.set(photo.id);
    this.photoService.comment(photo.id, comment).subscribe({
      next: (updated) => {
        this.s.savingCommentId.set(null);
        this.s.photos.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
        this.setCommentDraft(updated.id, updated.trainerComment ?? '');
        if (this.s.viewingPhoto()?.id === updated.id) this.s.viewingPhoto.set(updated);
        this.notify.success('Comentario guardado.');
      },
      error: (err) => {
        this.s.savingCommentId.set(null);
        this.notify.error(err, 'No se pudo guardar el comentario.');
      },
    });
  }
}
