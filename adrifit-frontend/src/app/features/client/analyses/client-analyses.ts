import { Component, ElementRef, OnDestroy, computed, effect, inject, signal, viewChild } from '@angular/core';
import { Location } from '@angular/common';
import { HttpEventType } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { AnalysisService } from '../../../core/services/analysis.service';
import { NotifyService } from '../../../core/services/notify.service';
import { ClientAnalysis } from '../../../shared/models/analysis.model';
import { apiErrorMessage, isoDate, openBlob, saveBlob } from '../../../shared/utils/download';
import { drafts as draftStore } from '../../../shared/utils/drafts';
import { compressImage, UnsupportedImageError } from '../../../shared/utils/image-compress';
import {
  MAX_ANALYSIS_BYTES, MAX_ANALYSIS_PHOTOS, dayLabel, documentsLabel, latestReviewedId, moveItem, rowMeta, shortDay, sizeLabel,
} from './analysis-utils';
import { ConfirmService } from '../../../core/services/confirm.service';

/** A photo of one sheet, already made smaller, with its preview. */
interface SheetPhoto {
  id: number;
  file: File;
  url: string;
}

interface UploadDraft {
  title: string;
  date: string;
  comment: string;
}

/** Long side of the photos of the sheets: a bit more than the progress photos so small print stays legible. */
const SHEET_PHOTO_SIDE = 2400;

@Component({
  selector: 'app-client-analyses',
  imports: [MatIconModule],
  templateUrl: './client-analyses.html',
  styleUrl: './client-analyses.scss',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ClientAnalyses implements OnDestroy {
  private readonly service = inject(AnalysisService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Opened from another screen of the app (Perfil): "back" returns there (otherwise to Perfil). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly today = isoDate();
  readonly maxPhotos = MAX_ANALYSIS_PHOTOS;
  /** Phones and tablets: "Hacer fotos" opens the camera; with a mouse it picks image files. */
  readonly touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  // ── History ─────────────────────────────────────────────────────────────
  readonly analyses = signal<ClientAnalysis[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly deletingId = signal<number | null>(null);
  /** Reviewed ones opened or closed by hand (the last reviewed one starts open). */
  private readonly toggled = signal<ReadonlySet<number>>(new Set());
  /** Read by screen readers after sending or deleting. */
  readonly announce = signal('');

  readonly countLabel = computed(() => documentsLabel(this.analyses().length));
  private readonly latestReviewed = computed(() => latestReviewedId(this.analyses()));

  // ── Upload sheet ────────────────────────────────────────────────────────
  readonly showSheet = signal(false);
  readonly photos = signal<SheetPhoto[]>([]);
  /** Sheet selected in the strip (its "Antes / Después / Quitar" bar). */
  readonly selected = signal<number | null>(null);
  readonly pdf = signal<File | null>(null);
  /** Photos still being made smaller. */
  readonly preparing = signal(0);
  readonly fileError = signal<string | null>(null);
  readonly uploading = signal(false);
  readonly progress = signal<number | null>(null);
  readonly uploadError = signal<string | null>(null);

  readonly title = signal('');
  readonly analysisDate = signal('');
  readonly clientComment = signal('');
  /** A blood test half filled in on another visit (title, date and note survive; the file has to be chosen again). */
  readonly draftTitle = signal<string | null>(null);

  readonly photosBytes = computed(() => this.photos().reduce((s, p) => s + p.file.size, 0));
  readonly hasDocument = computed(() => this.photos().length > 0 || !!this.pdf());
  readonly dateError = computed(() => (this.analysisDate() && this.analysisDate() > this.today ? 'La fecha no puede ser futura.' : null));
  readonly canSend = computed(() =>
    this.hasDocument() && !this.preparing() && !this.uploading() && !!this.title().trim() && !!this.analysisDate() && !this.dateError(),
  );
  /** Placeholders of the photos still being prepared. */
  readonly waiting = computed(() => Array.from({ length: this.preparing() }, (_, i) => i));
  readonly selectedIndex = computed(() => this.photos().findIndex((p) => p.id === this.selected()));

  private readonly camInput = viewChild<ElementRef<HTMLInputElement>>('camInput');
  private readonly galInput = viewChild<ElementRef<HTMLInputElement>>('galInput');
  private readonly pdfInput = viewChild<ElementRef<HTMLInputElement>>('pdfInput');
  private readonly sheetClose = viewChild<ElementRef<HTMLButtonElement>>('sheetClose');
  /** Button that opened the sheet: focus goes back to it on closing. */
  private opener: HTMLElement | null = null;
  private nextPhotoId = 1;

  constructor() {
    // What was typed in the upload form survives leaving the page (the PDF or photos have to be chosen again).
    const d = draftStore.load<UploadDraft>('analysis');
    if (d) {
      this.title.set(d.value.title ?? '');
      this.analysisDate.set(d.value.date ?? '');
      this.clientComment.set(d.value.comment ?? '');
      this.draftTitle.set((d.value.title ?? '').trim() || 'sin título');
    }
    effect(() => {
      const v: UploadDraft = { title: this.title(), date: this.analysisDate(), comment: this.clientComment() };
      if (v.title.trim() || v.comment.trim()) draftStore.save('analysis', v);
      else draftStore.clear('analysis');
    });
    this.load();
  }

  ngOnDestroy(): void {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.service.getMyAnalyses().subscribe({
      next: (list) => { this.analyses.set(list); this.loading.set(false); },
      error: (err) => { this.error.set(apiErrorMessage(err, 'No se pudieron cargar las analíticas.')); this.loading.set(false); },
    });
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/profile');
  }

  // ── Labels ──────────────────────────────────────────────────────────────

  meta(a: ClientAnalysis): string {
    return rowMeta(a);
  }

  uploadedLabel(a: ClientAnalysis): string {
    return `Subida ${dayLabel(a.uploadedAt)}`;
  }

  reviewedLabel(a: ClientAnalysis): string {
    return a.reviewedAt ? `Revisada el ${shortDay(a.reviewedAt)}.` : 'Revisada.';
  }

  size(bytes: number): string {
    return sizeLabel(bytes);
  }

  /** Reviewed ones: the last one reviewed is open; the others are a single line until tapped. */
  isOpen(a: ClientAnalysis): boolean {
    if (a.status !== 'REVIEWED') return true;
    return (a.id === this.latestReviewed()) !== this.toggled().has(a.id);
  }

  toggle(a: ClientAnalysis): void {
    this.toggled.update((s) => {
      const next = new Set(s);
      if (next.has(a.id)) next.delete(a.id);
      else next.add(a.id);
      return next;
    });
  }

  // ── Choosing the document ──────────────────────────────────────────────

  takePhotos(event: Event): void {
    this.rememberOpener(event);
    this.camInput()?.nativeElement.click();
  }

  pickGallery(): void {
    this.galInput()?.nativeElement.click();
  }

  pickPdf(event: Event): void {
    this.rememberOpener(event);
    this.pdfInput()?.nativeElement.click();
  }

  /** "Seguir" on the half-filled blood test: the sheet opens with what was typed. */
  resumeDraft(event: Event): void {
    this.rememberOpener(event);
    this.openSheet();
  }

  discardDraft(): void {
    this.title.set('');
    this.analysisDate.set('');
    this.clientComment.set('');
    this.draftTitle.set(null);
  }

  private rememberOpener(event: Event): void {
    if (!this.showSheet()) this.opener = event.currentTarget as HTMLElement | null;
  }

  private openSheet(): void {
    if (this.showSheet()) return;
    this.uploadError.set(null);
    this.showSheet.set(true);
    setTimeout(() => this.sheetClose()?.nativeElement.focus());
  }

  async onPhotos(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    this.fileError.set(null);
    this.uploadError.set(null);
    // Photos replace a PDF chosen before.
    this.pdf.set(null);
    this.openSheet();

    const room = MAX_ANALYSIS_PHOTOS - this.photos().length - this.preparing();
    if (room <= 0) {
      this.fileError.set(`Puedes enviar como máximo ${MAX_ANALYSIS_PHOTOS} fotos por analítica.`);
      return;
    }
    const take = files.slice(0, room);
    if (files.length > room) this.fileError.set(`Solo caben ${MAX_ANALYSIS_PHOTOS} fotos por analítica: se han añadido las primeras.`);

    this.preparing.update((n) => n + take.length);
    for (const file of take) {
      try {
        if (!file.type.startsWith('image/') && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) {
          throw new UnsupportedImageError(`"${file.name}" no es una foto.`);
        }
        const small = await compressImage(file, SHEET_PHOTO_SIDE, true);
        const photo: SheetPhoto = { id: this.nextPhotoId++, file: small, url: URL.createObjectURL(small) };
        if (!this.showSheet()) {
          URL.revokeObjectURL(photo.url);
          continue;
        }
        this.photos.update((list) => [...list, photo]);
        this.selected.set(photo.id);
      } catch (e) {
        this.fileError.set(e instanceof UnsupportedImageError ? e.message : `No se ha podido preparar "${file.name}". Prueba a hacerla de nuevo.`);
      } finally {
        this.preparing.update((n) => Math.max(0, n - 1));
      }
    }
    if (this.photosBytes() > MAX_ANALYSIS_BYTES) {
      this.fileError.set('Las fotos suman más de 15 MB. Quita alguna o envíalas en dos analíticas.');
    }
  }

  onPdf(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.fileError.set(null);
    this.uploadError.set(null);
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      this.fileError.set('Solo se permiten archivos PDF.');
    } else if (file.size > MAX_ANALYSIS_BYTES) {
      this.fileError.set('El archivo supera los 15 MB.');
    } else {
      // A PDF replaces the photos taken before.
      this.clearPhotos();
      this.pdf.set(file);
    }
    this.openSheet();
  }

  // ── Sheets (photos) ─────────────────────────────────────────────────────

  select(p: SheetPhoto): void {
    this.selected.set(this.selected() === p.id ? null : p.id);
  }

  move(dir: -1 | 1): void {
    const i = this.selectedIndex();
    if (i < 0) return;
    this.photos.update((list) => moveItem(list, i, dir));
    const n = this.selectedIndex() + 1;
    this.announce.set(`Hoja movida a la posición ${n} de ${this.photos().length}.`);
  }

  removeSelected(): void {
    const i = this.selectedIndex();
    if (i < 0) return;
    const list = this.photos();
    URL.revokeObjectURL(list[i].url);
    const rest = list.filter((_, k) => k !== i);
    this.photos.set(rest);
    this.selected.set(rest.length ? rest[Math.min(i, rest.length - 1)].id : null);
    if (this.photosBytes() <= MAX_ANALYSIS_BYTES && this.fileError()?.includes('15 MB')) this.fileError.set(null);
    this.announce.set(`Hoja ${i + 1} quitada. ${rest.length === 1 ? 'Queda 1 hoja' : `Quedan ${rest.length} hojas`}.`);
    // Focus stays in the strip.
    setTimeout(() => {
      const next = this.selected();
      const el = next != null
        ? this.host.nativeElement.querySelector<HTMLElement>(`[data-sheet="${next}"]`)
        : this.host.nativeElement.querySelector<HTMLElement>('.sh-add');
      el?.focus();
    });
  }

  private clearPhotos(): void {
    this.photos().forEach((p) => URL.revokeObjectURL(p.url));
    this.photos.set([]);
    this.selected.set(null);
  }

  // ── Sending ─────────────────────────────────────────────────────────────

  upload(): void {
    if (!this.canSend()) return;
    if (this.photos().length && this.photosBytes() > MAX_ANALYSIS_BYTES) {
      this.fileError.set('Las fotos suman más de 15 MB. Quita alguna o envíalas en dos analíticas.');
      return;
    }
    const title = this.title().trim();
    const comment = this.clientComment().trim() || null;
    this.uploading.set(true);
    this.progress.set(null);
    this.uploadError.set(null);
    const done = (a: ClientAnalysis) => {
      this.analyses.update((list) => [a, ...list.filter((x) => x.id !== a.id)]);
      this.uploading.set(false);
      this.progress.set(null);
      this.resetForm();
      this.closeSheet(true);
      this.notify.success('Analítica enviada. Adri la revisará y verás aquí su comentario.');
      this.announce.set(`Analítica «${a.title}» enviada.`);
    };
    const fail = (err: unknown) => {
      this.uploading.set(false);
      this.progress.set(null);
      this.uploadError.set(apiErrorMessage(err, 'No se pudo subir la analítica.'));
    };
    const pdf = this.pdf();
    if (pdf) {
      this.service.upload(title, this.analysisDate(), comment, pdf).subscribe({ next: done, error: fail });
      return;
    }
    this.service.uploadPhotos(title, this.analysisDate(), comment, this.photos().map((p) => p.file)).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) {
          this.progress.set(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        } else if (ev.type === HttpEventType.Response && ev.body) {
          done(ev.body);
        }
      },
      error: fail,
    });
  }

  /** Closing with photos or a PDF chosen asks first (what was typed stays as a draft). */
  async closeSheet(force = false): Promise<void> {
    if (!this.showSheet() || (this.uploading() && !force)) return;
    if (!force && this.hasDocument() && !await this.confirmer.ask(this.pdf() ? '¿Salir sin enviar el PDF?' : '¿Salir sin enviar? Se descartarán las fotos.')) return;
    this.clearPhotos();
    this.pdf.set(null);
    this.fileError.set(null);
    this.uploadError.set(null);
    this.showSheet.set(false);
    const typed = this.title().trim() || this.clientComment().trim();
    this.draftTitle.set(typed ? this.title().trim() || 'sin título' : null);
    const back = this.opener;
    this.opener = null;
    setTimeout(() => (back?.isConnected ? back : this.host.nativeElement.querySelector<HTMLElement>('.ub.p'))?.focus());
  }

  onEscape(): void {
    if (this.showSheet()) this.closeSheet();
  }

  resetForm(): void {
    this.title.set('');
    this.analysisDate.set('');
    this.clientComment.set('');
    this.draftTitle.set(null);
    this.clearPhotos();
    this.pdf.set(null);
    this.fileError.set(null);
  }

  // ── Rows ────────────────────────────────────────────────────────────────

  open(analysis: ClientAnalysis): void {
    this.service.downloadContent(analysis.id, 'inline', 'client').subscribe({
      next: (blob) => openBlob(blob),
      error: (err) => this.notify.error(err, 'No se pudo abrir la analítica.'),
    });
  }

  download(analysis: ClientAnalysis): void {
    this.service.downloadContent(analysis.id, 'attachment', 'client').subscribe({
      next: (blob) => saveBlob(blob, analysis.originalFileName || 'analitica.pdf'),
      error: (err) => this.notify.error(err, 'No se pudo descargar la analítica.'),
    });
  }

  async delete(analysis: ClientAnalysis): Promise<void> {
    if (!await this.confirmer.ask(`¿Eliminar la analítica «${analysis.title}»?`)) return;
    this.deletingId.set(analysis.id);
    this.service.deleteMyAnalysis(analysis.id).subscribe({
      next: () => {
        this.analyses.update((list) => list.filter((a) => a.id !== analysis.id));
        this.deletingId.set(null);
        this.announce.set(`Analítica «${analysis.title}» eliminada.`);
        setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.ub.p')?.focus());
      },
      error: (err) => {
        this.notify.error(err, 'No se pudo eliminar la analítica.');
        this.deletingId.set(null);
      },
    });
  }

  // ── Form fields ─────────────────────────────────────────────────────────

  onTitle(e: Event): void {
    this.title.set((e.target as HTMLInputElement).value);
  }

  onDate(e: Event): void {
    this.analysisDate.set((e.target as HTMLInputElement).value);
  }

  onComment(e: Event): void {
    this.clientComment.set((e.target as HTMLTextAreaElement).value);
  }
}
