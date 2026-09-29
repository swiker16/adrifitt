import { Component, ElementRef, OnDestroy, computed, inject, signal, effect } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { ReportService } from '../../../core/services/report.service';
import { NotifyService } from '../../../core/services/notify.service';
import { SecureImg } from '../../../shared/components/secure-img';
import { REPORT_MAX_PHOTOS, REPORT_MIN_PHOTOS, ReportForm, WeeklyReport } from '../../../shared/models/report.model';
import { ProgressPhoto } from '../../../shared/models/photo.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { PhotoLightbox } from './photo-lightbox';
import { hasLegacyMetrics, measureDeltas, parseDecimal, weightDeltas } from './report-utils';
import { compressImage, MAX_UPLOAD_BYTES, UnsupportedImageError } from '../../../shared/utils/image-compress';
import { draftFiles, drafts as draftStore } from '../../../shared/utils/drafts';
import { DraftNotice } from '../../../shared/components/draft-notice';
const MIN_WEIGHT = 20;
const MAX_WEIGHT = 400;
const MAX_COMMENT = 1000;

interface PickedPhoto {
  key: number;
  file: File;
  url: string;
}

@Component({
  selector: 'app-client-report',
  imports: [MatIconModule, DatePipe, DecimalPipe, RouterLink, SecureImg, PhotoLightbox, DraftNotice],
  templateUrl: './client-report.html',
  styleUrl: './client-report.scss',
})
export class ClientReport implements OnDestroy {
  private readonly reportService = inject(ReportService);
  private readonly notify = inject(NotifyService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly minPhotos = REPORT_MIN_PHOTOS;
  readonly maxPhotos = REPORT_MAX_PHOTOS;
  readonly maxComment = MAX_COMMENT;
  readonly hasLegacy = hasLegacyMetrics;

  // ── New check-in ────────────────────────────────────────────────────────
  readonly picked = signal<PickedPhoto[]>([]);
  readonly fileError = signal<string | null>(null);
  readonly weightText = signal('');
  readonly comments = signal('');
  readonly triedSubmit = signal(false);
  readonly weightTouched = signal(false);
  readonly saving = signal(false);
  readonly submitError = signal<string | null>(null);
  /** Phone photos are being resized before they are added. */
  readonly preparing = signal(false);
  readonly submitted = signal<WeeklyReport | null>(null);
  private nextKey = 1;
  /** When the check-in was recovered from a draft (weight, comments, measurements and photos). */
  readonly draftAt = signal<number | null>(null);
  /** Photos of the draft already read back (until then the photo draft must not be overwritten). */
  private readonly photosReady = signal(false);

  readonly weight = computed(() => parseDecimal(this.weightText()));
  readonly weightError = computed(() => {
    if (!this.weightTouched() && !this.triedSubmit()) return null;
    return this.weightValidation(this.weightText());
  });
  readonly photoCountError = computed(() => {
    const n = this.picked().length;
    if (!this.triedSubmit() && n <= this.maxPhotos) return null;
    if (n < this.minPhotos) return `Añade al menos ${this.minPhotos} fotos (te ${this.minPhotos - n === 1 ? 'falta 1' : 'faltan ' + (this.minPhotos - n)}).`;
    if (n > this.maxPhotos) return `Máximo ${this.maxPhotos} fotos.`;
    return null;
  });
  readonly photosOk = computed(() => this.picked().length >= this.minPhotos && this.picked().length <= this.maxPhotos);

  // ── Body measurements (plans that include them) ──────────────────────────
  readonly form = signal<ReportForm | null>(null);
  readonly measures = computed(() => this.form()?.measurementsRequired ? this.form()!.measurements : []);
  readonly measureText = signal<Record<string, string>>({});
  readonly measureValues = computed<Record<string, number | null>>(() => {
    const out: Record<string, number | null> = {};
    for (const m of this.measures()) out[m.key] = parseDecimal(this.measureText()[m.key]);
    return out;
  });
  readonly measuresOk = computed(() => this.measures().every((m) => {
    const v = this.measureValues()[m.key];
    return v != null && v >= 15 && v <= 250;
  }));
  readonly measuresError = computed(() => {
    if (!this.triedSubmit() || this.measuresOk()) return null;
    const missing = this.measures().filter((m) => {
      const v = this.measureValues()[m.key];
      return v == null || v < 15 || v > 250;
    }).map((m) => m.label);
    return `Indica en cm: ${missing.join(', ')}.`;
  });
  readonly lastMeasures = computed(() => {
    const last = this.history().find((r) => r.measurements?.length);
    return new Map((last?.measurements ?? []).map((m) => [m.key, m.value]));
  });

  readonly canSubmit = computed(() => this.photosOk() && this.weightValidation(this.weightText()) === null && this.measuresOk() && !this.saving());
  /** Steps (photos, weight, [measurements], comment) for the sticky bar. */
  readonly stepCount = computed(() => (this.measures().length ? 4 : 3));
  readonly stepsDone = computed(
    () => (this.photosOk() ? 1 : 0) + (this.weightValidation(this.weightText()) === null ? 1 : 0)
      + (this.measures().length && this.measuresOk() ? 1 : 0) + (this.comments().trim() ? 1 : 0),
  );

  // ── History ─────────────────────────────────────────────────────────────
  readonly history = signal<WeeklyReport[]>([]);
  readonly historyLoading = signal(true);
  readonly historyError = signal<string | null>(null);
  readonly deltas = computed(() => weightDeltas(this.history()));
  readonly mDeltas = computed(() => measureDeltas(this.history()));
  readonly lastWeight = computed(() => this.history()[0]?.weight ?? null);

  readonly editId = signal<number | null>(null);
  readonly editWeight = signal('');
  readonly editComments = signal('');
  readonly editError = signal<string | null>(null);
  readonly savingEdit = signal(false);

  // ── Lightbox ────────────────────────────────────────────────────────────
  readonly lbPhotos = signal<ProgressPhoto[]>([]);
  readonly lbIndex = signal<number | null>(null);
  readonly lbTitle = signal('');

  constructor() {
    const d = draftStore.load<{ weight: string; comments: string; measures: Record<string, string> }>('report');
    if (d) {
      this.weightText.set(d.value.weight ?? '');
      this.comments.set(d.value.comments ?? '');
      this.measureText.set(d.value.measures ?? {});
      this.draftAt.set(d.savedAt);
    }
    draftFiles.load('report').then((files) => {
      if (files.length && !this.picked().length) {
        this.picked.set(files.slice(0, this.maxPhotos).map((file) => ({ key: this.nextKey++, file, url: URL.createObjectURL(file) })));
        if (this.draftAt() === null) this.draftAt.set(Date.now());
      }
      this.photosReady.set(true);
    });
    effect(() => {
      const v = { weight: this.weightText(), comments: this.comments(), measures: this.measureText() };
      const any = v.weight.trim() || v.comments.trim() || Object.values(v.measures).some((x) => (x ?? '').trim());
      if (any) draftStore.save('report', v);
      else draftStore.clear('report');
    });
    effect(() => {
      const files = this.picked().map((p) => p.file);
      if (!this.photosReady()) return;
      if (files.length) void draftFiles.save('report', files);
      else void draftFiles.clear('report');
    });
    this.loadHistory();
    this.reportService.form().subscribe({
      next: (f) => this.form.set(f),
      error: (err) => this.notify.error(err, 'No se pudo preparar el formulario del seguimiento. Recarga la página antes de enviarlo.'),
    });
  }

  onMeasure(key: string, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.measureText.update((m) => ({ ...m, [key]: value }));
  }

  measureDelta(key: string): number | null {
    const now = this.measureValues()[key];
    const before = this.lastMeasures().get(key);
    return now != null && before != null ? Math.round((now - before) * 10) / 10 : null;
  }

  ngOnDestroy(): void {
    this.picked().forEach((p) => URL.revokeObjectURL(p.url));
  }

  loadHistory(): void {
    this.historyLoading.set(true);
    this.historyError.set(null);
    this.reportService.findMine().subscribe({
      next: (r) => {
        this.history.set([...r].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id));
        this.historyLoading.set(false);
      },
      error: (err) => {
        this.historyError.set(apiErrorMessage(err, 'No se pudieron cargar tus seguimientos.'));
        this.historyLoading.set(false);
      },
    });
  }

  // ── Photos ──────────────────────────────────────────────────────────────

  async onFiles(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = ''; // allow picking the same file again after removing it
    if (files.length === 0) return;
    this.submitError.set(null);

    const problems: string[] = [];
    const valid: File[] = [];
    this.preparing.set(true);
    try {
      // One at a time: decoding several 12-48 MP photos at once can run a phone out of memory.
      for (const f of files.slice(0, Math.max(this.maxPhotos - this.picked().length, 0) + 2)) {
        if (f.type && !f.type.startsWith('image/')) {
          problems.push(`"${f.name}" no es una imagen.`);
          continue;
        }
        try {
          const optimized = await compressImage(f);
          if (optimized.size > MAX_UPLOAD_BYTES) {
            problems.push(`"${f.name}" sigue pesando demasiado (máx. 10 MB).`);
          } else {
            valid.push(optimized);
          }
        } catch (e) {
          problems.push(e instanceof UnsupportedImageError ? e.message : `No se pudo preparar "${f.name}".`);
        }
      }
    } finally {
      this.preparing.set(false);
    }
    const room = this.maxPhotos - this.picked().length;
    if (valid.length > room) {
      problems.push(
        room <= 0
          ? `Ya tienes ${this.maxPhotos} fotos, el máximo. Quita alguna para añadir otra.`
          : `Solo caben ${room} ${room === 1 ? 'foto más' : 'fotos más'} (máximo ${this.maxPhotos}); se han ignorado ${valid.length - room}.`,
      );
    }
    const accepted = valid.slice(0, Math.max(room, 0)).map((file) => ({ key: this.nextKey++, file, url: URL.createObjectURL(file) }));
    if (accepted.length) this.picked.update((list) => [...list, ...accepted]);
    this.fileError.set(problems.length ? problems.join(' ') : null);
  }

  removePhoto(key: number): void {
    const p = this.picked().find((x) => x.key === key);
    if (p) URL.revokeObjectURL(p.url);
    this.picked.update((list) => list.filter((x) => x.key !== key));
    this.fileError.set(null);
  }

  // ── Fields ──────────────────────────────────────────────────────────────

  onWeight(event: Event): void {
    this.weightText.set((event.target as HTMLInputElement).value);
  }

  onComments(event: Event): void {
    this.comments.set((event.target as HTMLTextAreaElement).value);
  }

  private weightValidation(text: string): string | null {
    if (!text.trim()) return 'Indica tu peso de hoy.';
    const w = parseDecimal(text);
    if (w == null) return 'Escribe un número, por ejemplo 79,5.';
    if (w < MIN_WEIGHT || w > MAX_WEIGHT) return `El peso debe estar entre ${MIN_WEIGHT} y ${MAX_WEIGHT} kg.`;
    return null;
  }

  // ── Submit ──────────────────────────────────────────────────────────────

  submit(): void {
    this.triedSubmit.set(true);
    if (this.saving()) return;
    if (!this.canSubmit()) {
      this.submitError.set(null);
      return;
    }
    this.saving.set(true);
    this.submitError.set(null);
    const measurements: Record<string, number> = {};
    for (const m of this.measures()) measurements[m.key] = this.measureValues()[m.key]!;
    this.reportService.submitMine(this.weight()!, this.comments().trim() || null, this.picked().map((p) => p.file), measurements).subscribe({
      next: (r) => {
        this.saving.set(false);
        this.history.update((h) => [r, ...h.filter((x) => x.id !== r.id)]);
        this.submitted.set(r);
        this.clearForm();
        this.host.nativeElement.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      },
      error: (err) => {
        this.saving.set(false);
        this.submitError.set(
          err?.status === 0
            ? 'Se ha cortado la conexión al enviar. Comprueba tu cobertura o wifi e inténtalo de nuevo: no se ha perdido nada.'
            : err?.status === 413
              ? 'Las fotos pesan demasiado para el servidor. Quita alguna o inténtalo con otras fotos.'
              : apiErrorMessage(err, 'No se pudo enviar el seguimiento. Inténtalo de nuevo.'),
        );
      },
    });
  }

  /** "Descartar" on the recovered notice. */
  discardDraft(): void {
    this.clearForm();
  }

  private clearForm(): void {
    draftStore.clear('report');
    void draftFiles.clear('report');
    this.draftAt.set(null);
    this.picked().forEach((p) => URL.revokeObjectURL(p.url));
    this.picked.set([]);
    this.weightText.set('');
    this.measureText.set({});
    this.comments.set('');
    this.triedSubmit.set(false);
    this.weightTouched.set(false);
    this.fileError.set(null);
    this.submitError.set(null);
  }

  newCheckIn(): void {
    this.submitted.set(null);
  }

  // ── Edit a pending check-in ─────────────────────────────────────────────

  startEdit(r: WeeklyReport): void {
    this.editId.set(r.id);
    this.editWeight.set(String(r.weight).replace('.', ','));
    this.editComments.set(r.comments ?? '');
    this.editError.set(null);
  }

  cancelEdit(): void {
    this.editId.set(null);
    this.editError.set(null);
  }

  onEditWeight(event: Event): void {
    this.editWeight.set((event.target as HTMLInputElement).value);
  }

  onEditComments(event: Event): void {
    this.editComments.set((event.target as HTMLTextAreaElement).value);
  }

  saveEdit(r: WeeklyReport): void {
    const problem = this.weightValidation(this.editWeight());
    if (problem) {
      this.editError.set(problem);
      return;
    }
    if (this.savingEdit()) return;
    this.savingEdit.set(true);
    this.editError.set(null);
    this.reportService.updateMine(r.id, parseDecimal(this.editWeight())!, this.editComments().trim() || null).subscribe({
      next: (updated) => {
        this.savingEdit.set(false);
        this.history.update((h) => h.map((x) => (x.id === updated.id ? updated : x)));
        if (this.submitted()?.id === updated.id) this.submitted.set(updated);
        this.editId.set(null);
        this.notify.success('Seguimiento actualizado');
      },
      error: (err) => {
        this.savingEdit.set(false);
        this.editError.set(apiErrorMessage(err, 'No se pudo guardar el cambio.'));
      },
    });
  }

  // ── Lightbox ────────────────────────────────────────────────────────────

  openPhotos(r: WeeklyReport, index: number): void {
    this.lbPhotos.set(r.photos ?? []);
    this.lbTitle.set('Seguimiento');
    this.lbIndex.set(index);
  }
}
