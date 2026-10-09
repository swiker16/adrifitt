import { Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { MatIconModule } from '@angular/material/icon';
import { Subscription, firstValueFrom } from 'rxjs';
import { AnalysisService } from '../../../../core/services/analysis.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { ClientAnalysis } from '../../../../shared/models/analysis.model';
import { apiErrorMessage, openBlob, saveBlob } from '../../../../shared/utils/download';
import { ClientDetailStore } from './client-detail.store';

interface LoadedPdf { id: number; url: string; blob: Blob; }

/**
 * "Analíticas" tab of the client's file: the blood tests and reports they upload, the PDF inside the
 * page, and the review (comment the client sees, internal note, reviewed).
 */
@Component({
  selector: 'app-client-analyses-tab',
  imports: [DatePipe, MatIconModule],
  templateUrl: './analyses-tab.html',
  styleUrl: './analyses-tab.scss',
})
export class AnalysesTab implements OnDestroy {
  readonly s = inject(ClientDetailStore);
  private readonly analysisService = inject(AnalysisService);
  private readonly notify = inject(NotifyService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly selectedId = signal<number | null>(null);
  /** Pending first (newest upload first), then the reviewed ones (last reviewed first). */
  readonly ordered = computed(() => {
    const list = this.s.clientAnalyses();
    const pending = list.filter((a) => a.status !== 'REVIEWED').sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    const reviewed = list.filter((a) => a.status === 'REVIEWED')
      .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? '') || b.uploadedAt.localeCompare(a.uploadedAt));
    return [...pending, ...reviewed];
  });
  readonly selected = computed(() => this.s.clientAnalyses().find((a) => a.id === this.selectedId()) ?? null);
  readonly firstName = computed(() => this.s.client()?.firstName || 'el cliente');

  // ── PDF ──
  readonly pdf = signal<LoadedPdf | null>(null);
  readonly pdfLoading = signal(false);
  readonly pdfError = signal<string | null>(null);
  /** The browser shows PDFs inside the page (Chrome on Android doesn't: there, "Abrir PDF"). */
  readonly canEmbed = typeof navigator === 'undefined' || (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false;
  readonly frame = computed<{ key: number; src: SafeResourceUrl }[]>(() => {
    const p = this.pdf();
    return p ? [{ key: p.id, src: this.sanitizer.bypassSecurityTrustResourceUrl(`${p.url}#navpanes=0&view=FitH`) }] : [];
  });
  private pdfSub: Subscription | null = null;

  // ── Review ──
  readonly comment = signal('');
  readonly note = signal('');
  readonly saving = signal(false);
  readonly changed = computed(() => {
    const a = this.selected();
    return !!a && (this.comment().trim() !== (a.trainerComment ?? '') || this.note().trim() !== (a.trainerInternalNote ?? ''));
  });

  constructor() {
    // Something is always open: the first pending one, or the latest.
    effect(() => {
      const list = this.ordered();
      const id = untracked(this.selectedId);
      if (list.length && (id === null || !list.some((a) => a.id === id))) untracked(() => this.select(list[0]));
    });
  }

  ngOnDestroy(): void {
    this.pdfSub?.unsubscribe();
    this.releasePdf();
  }

  select(a: ClientAnalysis): void {
    if (this.selectedId() === a.id) return;
    this.selectedId.set(a.id);
    this.comment.set(a.trainerComment ?? '');
    this.note.set(a.trainerInternalNote ?? '');
    this.loadPdf(a);
  }

  private loadPdf(a: ClientAnalysis): void {
    this.pdfSub?.unsubscribe();
    this.releasePdf();
    this.pdfError.set(null);
    this.pdfLoading.set(true);
    this.pdfSub = this.analysisService.downloadContent(a.id, 'inline', 'trainer').subscribe({
      next: (res) => {
        // Always handed to the browser as a PDF, whatever came in: never shown as a page of this site.
        const blob = new Blob([res], { type: 'application/pdf' });
        this.pdf.set({ id: a.id, url: URL.createObjectURL(blob), blob });
        this.pdfLoading.set(false);
      },
      error: (err) => {
        this.pdfLoading.set(false);
        this.pdfError.set(apiErrorMessage(err, 'No se pudo abrir el PDF.'));
      },
    });
  }

  retryPdf(): void {
    const a = this.selected();
    if (a) this.loadPdf(a);
  }

  private releasePdf(): void {
    const p = this.pdf();
    if (p) URL.revokeObjectURL(p.url);
    this.pdf.set(null);
  }

  openInTab(): void {
    const p = this.pdf();
    if (p) openBlob(p.blob);
  }

  download(a: ClientAnalysis): void {
    const name = a.originalFileName || `analitica-${a.id}.pdf`;
    const p = this.pdf();
    if (p && p.id === a.id) {
      saveBlob(p.blob, name);
      return;
    }
    this.analysisService.downloadContent(a.id, 'attachment', 'trainer').subscribe({
      next: (blob) => saveBlob(blob, name),
      error: (err) => this.notify.error(err, 'No se pudo descargar la analítica.'),
    });
  }

  /** Marks it reviewed with the comment and the note (or saves them again on a reviewed one). */
  async save(): Promise<void> {
    const a = this.selected();
    if (!a || this.saving()) return;
    const note = this.note().trim();
    const wasPending = a.status !== 'REVIEWED';
    this.saving.set(true);
    try {
      // The review keeps the previous note when none is sent: an emptied note is removed first.
      if (!note && a.trainerInternalNote) await firstValueFrom(this.analysisService.saveNote(a.id, ''));
      const updated = await firstValueFrom(this.analysisService.review(a.id, {
        trainerInternalNote: note || undefined,
        trainerComment: this.comment().trim(),
      }));
      this.s.clientAnalyses.update((list) => list.map((x) => (x.id === a.id ? updated : x)));
      this.comment.set(updated.trainerComment ?? '');
      this.note.set(updated.trainerInternalNote ?? '');
      this.notify.success(wasPending ? 'Analítica revisada.' : 'Cambios guardados.');
      // Next one still to review, if any.
      if (wasPending) {
        const next = this.ordered().find((x) => x.status !== 'REVIEWED');
        if (next) this.select(next);
      }
    } catch (err) {
      this.notify.error(err, 'No se pudo guardar la revisión.');
    } finally {
      this.saving.set(false);
    }
  }
}
