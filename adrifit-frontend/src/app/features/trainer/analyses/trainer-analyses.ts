import { formatDate } from '@angular/common';
import { Component, ElementRef, LOCALE_ID, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Subscription, firstValueFrom } from 'rxjs';
import { AnalysisService } from '../../../core/services/analysis.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { ClientAnalysis } from '../../../shared/models/analysis.model';
import { apiErrorMessage, openBlob, saveBlob } from '../../../shared/utils/download';
import { drafts } from '../../../shared/utils/drafts';

type Filter = 'UPLOADED' | 'REVIEWED' | 'ALL';
type NoteState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface Group { id: string; title: string | null; items: ClientAnalysis[]; reviewed: boolean; }
interface LoadedPdf { id: number; url: string; blob: Blob; pages: number | null; }
interface Frame { key: string; src: SafeResourceUrl; }

/** Reviewed analyses shown under the pending ones ("Revisadas recientemente"). */
const RECENT = 5;
/** Zoom steps of the viewer (%); null = fit to the width. */
const ZOOMS = [50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300];
/** Width of an A4 page at 100 % (96 dpi), to know which step comes after "fit to width". */
const A4_WIDTH_PX = 794;
/** Notes typed and not yet saved on the server, per analysis (kept on the device). */
const NOTE_DRAFTS = 'analysis-notes';
const NOTE_DEBOUNCE_MS = 1200;
/** List, viewer and review panel side by side from here; below, one pane at a time. */
const WIDE = '(min-width: 1280px)';

/** Lower case and without accents, to search "analitica" and find "Analítica". */
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "2026-10-02" → local date (not UTC midnight, which is the day before in America). */
function localDay(isoDay: string): Date {
  const [y, m, d] = isoDay.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/**
 * Number of pages of a PDF, read from its page tree (best effort: compressed object streams hide it,
 * then null and the viewer simply doesn't say it).
 */
async function countPages(blob: Blob): Promise<number | null> {
  if (blob.size > 25 * 1024 * 1024) return null;
  try {
    const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
    let total = 0;
    for (const m of text.matchAll(/\/Type\s*\/Pages(?![A-Za-z])/g)) {
      const around = text.slice(Math.max(0, m.index - 400), m.index + 400);
      for (const c of around.matchAll(/\/Count\s+(\d+)/g)) total = Math.max(total, Number(c[1]));
    }
    if (!total) total = (text.match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
    return total > 0 && total < 5000 ? total : null;
  } catch {
    return null;
  }
}

/**
 * "Analíticas": blood tests and other PDF reports the clients upload. List, the PDF inside the page
 * and the review panel (client, previous analyses, comment, internal note, review and next).
 */
@Component({
  selector: 'app-trainer-analyses',
  imports: [RouterLink, MatIconModule],
  templateUrl: './trainer-analyses.html',
  styleUrl: './trainer-analyses.scss',
  host: { '[class.detail-open]': 'selectedId() !== null' },
})
export class TrainerAnalyses implements OnInit, OnDestroy {
  private readonly analysisService = inject(AnalysisService);
  private readonly notify = inject(NotifyService);
  private readonly dashboard = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly locale = inject(LOCALE_ID);

  readonly analyses = signal<ClientAnalysis[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<Filter>('UPLOADED');
  readonly query = signal('');
  readonly selectedId = signal<number | null>(null);
  /** Analysis being downloaded (button disabled meanwhile). */
  readonly busyId = signal<number | null>(null);
  readonly reviewing = signal(false);
  readonly showPrevious = signal(false);

  // ── Internal note (saved on its own while typing) ─────────────────────────
  readonly noteText = signal('');
  readonly noteState = signal<NoteState>('idle');
  readonly noteError = signal<string | null>(null);
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  private noteDrafts: Record<number, string> = drafts.load<Record<number, string>>(NOTE_DRAFTS)?.value ?? {};
  /** Note saves and reviews go one after the other, so an older text never lands after a newer one. */
  private noteQueue: Promise<void> = Promise.resolve();

  // ── PDF viewer ─────────────────────────────────────────────────────────────
  readonly pdf = signal<LoadedPdf | null>(null);
  readonly pdfLoading = signal(false);
  readonly pdfError = signal<string | null>(null);
  /** Zoom in %; null = fit to the width. */
  readonly zoom = signal<number | null>(null);
  readonly maxZoom = ZOOMS[ZOOMS.length - 1];
  /** The browser shows PDFs inside the page (Chrome on Android doesn't: there, "Ver PDF" opens it). */
  readonly canEmbed = typeof navigator === 'undefined' || (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false;
  private pdfSub: Subscription | null = null;
  private readonly viewerBody = viewChild<ElementRef<HTMLElement>>('viewerBody');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  readonly selected = computed(() => this.analyses().find((a) => a.id === this.selectedId()) ?? null);
  /** Pending ones, newest upload first (as the API sends them). */
  readonly pending = computed(() => this.analyses().filter((a) => a.status !== 'REVIEWED'));
  /** Reviewed ones, last reviewed first. */
  readonly reviewed = computed(() =>
    this.analyses().filter((a) => a.status === 'REVIEWED').sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? '')));
  readonly pendingCount = computed(() => this.pending().length);

  /** The list: pending on top and, under them, the recently reviewed (or what the filter asks for). */
  readonly groups = computed<Group[]>(() => {
    const q = plain(this.query().trim());
    const match = (a: ClientAnalysis) => !q || plain(`${a.title} ${a.clientName ?? ''} ${a.originalFileName ?? ''}`).includes(q);
    const pending = this.pending().filter(match);
    const reviewed = this.reviewed().filter(match);
    switch (this.filter()) {
      case 'UPLOADED':
        return [
          { id: 'pending', title: null, items: pending, reviewed: false },
          { id: 'recent', title: 'Revisadas recientemente', items: q ? reviewed : reviewed.slice(0, RECENT), reviewed: true },
        ];
      case 'REVIEWED':
        return [{ id: 'reviewed', title: null, items: reviewed, reviewed: true }];
      default:
        return [
          { id: 'pending', title: 'Pendientes', items: pending, reviewed: false },
          { id: 'reviewed', title: 'Revisadas', items: reviewed, reviewed: true },
        ];
    }
  });
  readonly shownCount = computed(() => this.groups().reduce((n, g) => n + g.items.length, 0));

  /** The same client's earlier analyses, to compare (most recent first). */
  readonly previous = computed(() => {
    const s = this.selected();
    if (!s) return [];
    return this.analyses()
      .filter((a) => a.clientId === s.clientId && a.id !== s.id
        && (a.analysisDate < s.analysisDate || (a.analysisDate === s.analysisDate && a.uploadedAt < s.uploadedAt)))
      .sort((a, b) => b.analysisDate.localeCompare(a.analysisDate) || b.uploadedAt.localeCompare(a.uploadedAt));
  });

  /** Next pending after the selected one (for the button of a reviewed analysis). */
  readonly nextPending = computed(() => {
    const s = this.selected();
    return s ? this.nextPendingAfter(s.id, this.pending()) : this.pending()[0] ?? null;
  });

  /** The PDF frame; a new element for each analysis or zoom (the viewer reads them only when it opens). */
  readonly frame = computed<Frame[]>(() => {
    const p = this.pdf();
    if (!p) return [];
    const z = this.zoom();
    const view = z ? `zoom=${z}` : 'view=FitH';
    return [{ key: `${p.id}-${z ?? 'fit'}`, src: this.sanitizer.bypassSecurityTrustResourceUrl(`${p.url}#toolbar=0&navpanes=0&${view}`) }];
  });

  readonly firstName = computed(() => (this.selected()?.clientName ?? '').split(' ')[0] || 'el cliente');

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this.flushNote();
    this.pdfSub?.unsubscribe();
    this.releasePdf();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.analysisService.findAll(null).subscribe({
      next: (list) => {
        this.analyses.set(list);
        this.loading.set(false);
        const wanted = Number(this.route.snapshot.queryParamMap.get('id')) || this.selectedId();
        if (wanted && list.some((a) => a.id === wanted)) {
          if (this.selectedId() !== wanted) this.select(wanted, false);
        } else if (wanted) {
          this.notify.error('No se ha encontrado esa analítica (puede que el cliente la haya borrado).');
          this.selectedId.set(null);
          this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
        }
        this.selectFirstIfWide();
      },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar las analíticas.'));
      },
    });
  }

  setFilter(f: Filter): void {
    this.filter.set(f);
    this.selectFirstIfWide();
  }

  /** Three columns: something is always open in the viewer. */
  private selectFirstIfWide(): void {
    if (this.selectedId() !== null || !this.isWide()) return;
    const first = this.groups().find((g) => g.items.length)?.items[0];
    if (first) this.select(first.id, false);
  }

  private isWide(): boolean {
    return typeof matchMedia !== 'undefined' && matchMedia(WIDE).matches;
  }

  select(id: number, fromUser = true): void {
    if (this.selectedId() === id) return;
    const a = this.analyses().find((x) => x.id === id);
    if (!a) return;
    this.flushNote();
    this.selectedId.set(id);
    this.showPrevious.set(false);
    this.restoreNote(a);
    this.loadPdf(a);
    this.router.navigate([], { relativeTo: this.route, queryParams: { id }, replaceUrl: true });
    if (fromUser && !this.isWide()) {
      // One pane: the analysis replaces the list; start at its top and tell screen readers.
      document.querySelector('.main')?.scrollTo({ top: 0 });
      setTimeout(() => document.getElementById('an-detail-title')?.focus({ preventScroll: true }));
    }
  }

  /** Back to the list (phones and tablets). */
  close(): void {
    const id = this.selectedId();
    this.flushNote();
    this.selectedId.set(null);
    this.pdfSub?.unsubscribe();
    this.pdfLoading.set(false);
    this.releasePdf();
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    if (id !== null) setTimeout(() => document.getElementById('an-' + id)?.focus());
  }

  /** Empties the search and leaves the cursor in it, to type another one. */
  clearSearch(): void {
    this.query.set('');
    this.searchInput()?.nativeElement.focus();
  }

  // ── PDF ───────────────────────────────────────────────────────────────────

  private loadPdf(a: ClientAnalysis): void {
    if (this.pdf()?.id === a.id) return;
    this.pdfSub?.unsubscribe();
    this.releasePdf();
    this.pdfError.set(null);
    this.pdfLoading.set(true);
    this.pdfSub = this.analysisService.downloadContent(a.id, 'inline', 'trainer').subscribe({
      next: (res) => {
        // Always handed to the browser as a PDF, whatever came in: never shown as a page of this site.
        const blob = new Blob([res], { type: 'application/pdf' });
        this.pdf.set({ id: a.id, url: URL.createObjectURL(blob), blob, pages: null });
        this.pdfLoading.set(false);
        countPages(blob).then((pages) => {
          const p = this.pdf();
          if (p && p.id === a.id && pages) this.pdf.set({ ...p, pages });
        });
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

  /** In a tab of its own (phones, or to see it bigger). */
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
    this.busyId.set(a.id);
    this.analysisService.downloadContent(a.id, 'attachment', 'trainer').subscribe({
      next: (blob) => {
        this.busyId.set(null);
        saveBlob(blob, name);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo descargar la analítica.');
      },
    });
  }

  zoomIn(): void {
    const current = this.zoom() ?? this.fitPercent();
    this.zoom.set(ZOOMS.find((z) => z > current + 2) ?? ZOOMS[ZOOMS.length - 1]);
  }

  zoomOut(): void {
    const current = this.zoom() ?? this.fitPercent();
    const smaller = [...ZOOMS].reverse().find((z) => z < current - 2);
    if (smaller) this.zoom.set(smaller);
  }

  /** Fit to the width ⇄ 100 %. */
  toggleFit(): void {
    this.zoom.set(this.zoom() ? null : 100);
  }

  private fitPercent(): number {
    const w = this.viewerBody()?.nativeElement.clientWidth ?? 600;
    return Math.max(25, Math.round(((w - 40) / A4_WIDTH_PX) * 100));
  }

  // ── Internal note ─────────────────────────────────────────────────────────

  private restoreNote(a: ClientAnalysis): void {
    this.clearNoteTimer();
    this.noteError.set(null);
    const saved = a.trainerInternalNote ?? '';
    const draft = this.noteDrafts[a.id];
    if (draft !== undefined && draft.trim() !== saved.trim()) {
      // Typed here and not saved (no connection, app closed…): saved now.
      this.noteText.set(draft);
      this.noteState.set('dirty');
      this.scheduleNoteSave();
    } else {
      if (draft !== undefined) this.forgetDraft(a.id);
      this.noteText.set(saved);
      this.noteState.set('idle');
    }
  }

  onNoteInput(value: string): void {
    const id = this.selectedId();
    if (id === null) return;
    this.noteText.set(value);
    this.noteState.set('dirty');
    this.noteError.set(null);
    this.noteDrafts = { ...this.noteDrafts, [id]: value };
    drafts.save(NOTE_DRAFTS, this.noteDrafts);
    this.scheduleNoteSave();
  }

  /** Saves the note now if it changed (leaving the field, changing analysis, leaving the page). */
  flushNote(): void {
    this.clearNoteTimer();
    const id = this.selectedId();
    const state = this.noteState();
    if (id === null || (state !== 'dirty' && state !== 'error')) return;
    this.persistNote(id, this.noteText());
  }

  private scheduleNoteSave(): void {
    this.clearNoteTimer();
    this.noteTimer = setTimeout(() => this.flushNote(), NOTE_DEBOUNCE_MS);
  }

  private clearNoteTimer(): void {
    if (this.noteTimer) clearTimeout(this.noteTimer);
    this.noteTimer = null;
  }

  private persistNote(id: number, text: string): void {
    const value = text.trim();
    if (this.selectedId() === id) this.noteState.set('saving');
    this.noteQueue = this.noteQueue.then(async () => {
      const current = this.analyses().find((x) => x.id === id);
      if (!current) return;
      try {
        if (value !== (current.trainerInternalNote ?? '').trim()) {
          const updated = await firstValueFrom(this.analysisService.saveNote(id, value));
          this.patchLocal(id, { trainerInternalNote: updated.trainerInternalNote ?? undefined });
        }
        if ((this.noteDrafts[id] ?? '').trim() === value) this.forgetDraft(id);
        if (this.selectedId() === id && this.noteText().trim() === value && this.noteState() === 'saving') this.noteState.set('saved');
      } catch (err) {
        if (this.selectedId() === id) {
          this.noteState.set('error');
          this.noteError.set(apiErrorMessage(err, 'No se pudo guardar la nota.'));
        } else {
          this.notify.error(err, 'No se pudo guardar la nota de la otra analítica (sigue en este dispositivo).');
        }
      }
    });
  }

  private forgetDraft(id: number): void {
    if (!(id in this.noteDrafts)) return;
    const { [id]: _, ...rest } = this.noteDrafts;
    this.noteDrafts = rest;
    if (Object.keys(rest).length) drafts.save(NOTE_DRAFTS, rest);
    else drafts.clear(NOTE_DRAFTS);
  }

  private patchLocal(id: number, patch: Partial<ClientAnalysis>): void {
    this.analyses.update((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  // ── Review ────────────────────────────────────────────────────────────────

  /** Marks it reviewed (with the note) and opens the next pending one. */
  reviewAndNext(): void {
    const a = this.selected();
    if (!a || a.status === 'REVIEWED' || this.reviewing()) return;
    this.clearNoteTimer();
    const note = this.noteText().trim();
    const order = this.pending();
    this.reviewing.set(true);
    this.noteQueue = this.noteQueue.then(async () => {
      try {
        const current = this.analyses().find((x) => x.id === a.id) ?? a;
        // The review keeps the previous note when none is sent: an emptied note is removed first.
        if (!note && current.trainerInternalNote) await firstValueFrom(this.analysisService.saveNote(a.id, ''));
        const updated = await firstValueFrom(this.analysisService.review(a.id, { trainerInternalNote: note || undefined }));
        this.patchLocal(a.id, {
          ...updated,
          clientName: updated.clientName ?? current.clientName,
          trainerInternalNote: updated.trainerInternalNote ?? undefined,
        });
        this.forgetDraft(a.id);
        this.dashboard.notifyChanged();
        this.reviewing.set(false);
        if (this.selectedId() !== a.id) {
          this.notify.success('Analítica marcada como revisada.');
          return;
        }
        if (this.noteText().trim() === note) this.noteState.set('idle');
        const next = this.nextPendingAfter(a.id, order.filter((x) => this.pending().some((p) => p.id === x.id)));
        if (next) {
          this.select(next.id);
          this.notify.success(`Revisada. Siguiente: ${next.title}${next.clientName ? ' · ' + next.clientName : ''}`);
        } else {
          this.notify.success('Revisada. No te quedan analíticas pendientes.');
        }
      } catch (err) {
        this.reviewing.set(false);
        this.notify.error(err, 'No se pudo marcar como revisada.');
      }
    });
  }

  goToNextPending(): void {
    const next = this.nextPending();
    if (next) this.select(next.id);
  }

  /** The one after `id` in the list order, or the first one left. */
  private nextPendingAfter(id: number, list: ClientAnalysis[]): ClientAnalysis | null {
    const i = list.findIndex((a) => a.id === id);
    const rest = list.filter((a) => a.id !== id);
    if (!rest.length) return null;
    return i >= 0 && i < list.length - 1 ? list[i + 1] : rest[0];
  }

  // ── Formatting ────────────────────────────────────────────────────────────

  initials(name: string | null | undefined): string {
    const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
    return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?';
  }

  /** "2 oct" (with the year when it is not this one). */
  day(isoDay: string): string {
    const d = localDay(isoDay);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return formatDate(d, sameYear ? 'd MMM' : 'd MMM y', this.locale).replace(/\./g, '');
  }

  /** "2 oct 2026". */
  fullDay(isoDay: string): string {
    return formatDate(localDay(isoDay), 'd MMM y', this.locale).replace(/\./g, '');
  }

  /** "Hoy 08:31", "Ayer 21:14" or "28 sep, 18:40". */
  stamp(iso: string): string {
    const d = new Date(iso);
    const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(new Date()) - start(d)) / 86_400_000);
    const time = formatDate(d, 'HH:mm', this.locale);
    if (days === 0) return `Hoy ${time}`;
    if (days === 1) return `Ayer ${time}`;
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return `${formatDate(d, sameYear ? 'd MMM' : 'd MMM y', this.locale).replace(/\./g, '')}, ${time}`;
  }

  /** "1,2 MB", "840 KB". */
  fileSize(bytes: number | null | undefined): string {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
}
