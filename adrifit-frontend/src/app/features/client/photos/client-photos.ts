import { Component, ElementRef, LOCALE_ID, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { Location, formatDate, formatNumber } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { PhotoService } from '../../../core/services/photo.service';
import { ReportService } from '../../../core/services/report.service';
import { NotifyService } from '../../../core/services/notify.service';
import { SecureImg } from '../../../shared/components/secure-img';
import { apiErrorMessage, isoDate } from '../../../shared/utils/download';
import { toDate } from '../../../shared/utils/weeks';
import { POSE_CHOICES, POSE_LABEL, PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';
import { WeeklyReport } from '../../../shared/models/report.model';
import { compressImage, MAX_UPLOAD_BYTES, UnsupportedImageError } from '../../../shared/utils/image-compress';
import { PhotoPair, defaultPair, groupByDay, pairForPose, poseName, reportsWithPoses, visibleThumbs, weightChange } from './photo-utils';
import { ConfirmService } from '../../../core/services/confirm.service';

/** Pose filter, or 'REPORT' = photos sent with a check-in (seguimiento). */
type PhotoFilter = PhotoPose | 'ALL' | 'REPORT';

interface FilterOption {
  id: PhotoFilter;
  label: string;
  count: number;
}

interface PhotoGroup {
  date: string;
  /** "Hoy · 8 oct", "Ayer · 7 oct", "1 oct" or "12 jun 2025". */
  label: string;
  photos: ProgressPhoto[];
  /** Thumbnails shown (3 and "+N" when the day has more than 4 and is not opened). */
  shown: ProgressPhoto[];
  more: number;
  /** "Seguimiento · 74,1 kg" when the photos came with a check-in. */
  report: string | null;
  /** Trainer comments of the day's photos (said once each; with the pose when there are several). */
  comments: { id: number; who: string; text: string }[];
}

type Role = 'before' | 'after';

/** Limits of the comparator's divider (% of the width from the left). */
const SPLIT_MIN = 15;
const SPLIT_MAX = 85;

@Component({
  selector: 'app-client-photos',
  imports: [MatIconModule, SecureImg],
  templateUrl: './client-photos.html',
  styleUrl: './client-photos.scss',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ClientPhotos implements OnDestroy {
  private readonly photoService = inject(PhotoService);
  private readonly confirmer = inject(ConfirmService);
  private readonly reportService = inject(ReportService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Opened from another screen of the app (Perfil): "back" returns there (otherwise to Perfil). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly today = isoDate();
  readonly poseLabel = POSE_LABEL;
  readonly poses = POSE_CHOICES;
  readonly splitMin = SPLIT_MIN;
  readonly splitMax = SPLIT_MAX;

  // ── Gallery ─────────────────────────────────────────────────────────────
  readonly photos = signal<ProgressPhoto[]>([]);
  /** Check-ins, for the weight of the days the photos came with one (optional: without them no weight). */
  readonly reports = signal<WeeklyReport[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly poseFilter = signal<PhotoFilter>('ALL');
  readonly deletingId = signal<number | null>(null);
  /** Days whose "+N" was opened. */
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Text read by screen readers when the comparison changes. */
  readonly announce = signal('');

  // ── Upload form ─────────────────────────────────────────────────────────
  readonly showForm = signal(false);
  readonly file = signal<File | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly takenOn = signal(isoDate());
  readonly pose = signal<PhotoPose>('FRONT');
  readonly notes = signal('');
  readonly fileError = signal<string | null>(null);
  readonly uploadError = signal<string | null>(null);
  readonly uploading = signal(false);

  // ── Viewer ──────────────────────────────────────────────────────────────
  readonly viewing = signal<ProgressPhoto | null>(null);
  private readonly viewerClose = viewChild<ElementRef<HTMLButtonElement>>('viewerClose');
  /** Thumbnail that opened the viewer: focus goes back to it on closing. */
  private viewerFrom: number | null = null;

  // ── Comparator ──────────────────────────────────────────────────────────
  /** Photos picked by hand (or by a pose filter / Mi progreso): [before, after]. Null = the default pair. */
  readonly chosen = signal<[number, number] | null>(null);
  /** Divider position, % of the width from the left. */
  readonly split = signal(50);
  private readonly cmpBox = viewChild<ElementRef<HTMLElement>>('cmpBox');
  private drag: { id: number; x: number; y: number; on: boolean } | null = null;

  private readonly weights = computed(() => new Map(this.reports().map((r) => [r.id, r.weight] as [number, number])));
  private readonly withPoses = computed(() => reportsWithPoses(this.photos()));

  readonly reportCount = computed(() => this.photos().filter((p) => p.reportId != null).length);

  readonly filters = computed<FilterOption[]>(() => {
    const list: FilterOption[] = [
      { id: 'ALL', label: 'Todas', count: this.photos().length },
      { id: 'FRONT', label: 'Frontal', count: this.countFor('FRONT') },
      { id: 'SIDE_RIGHT', label: 'Perfil derecho', count: this.countFor('SIDE_RIGHT') },
      { id: 'SIDE_LEFT', label: 'Perfil izquierdo', count: this.countFor('SIDE_LEFT') },
      { id: 'BACK', label: 'Espalda', count: this.countFor('BACK') },
    ];
    const old = this.countFor('SIDE');
    if (old > 0) list.splice(3, 0, { id: 'SIDE', label: 'Perfil', count: old });
    const other = this.countFor('OTHER');
    if (other > 0) list.push({ id: 'OTHER', label: 'Libres', count: other });
    if (this.reportCount() > 0) list.push({ id: 'REPORT', label: 'Seguimientos', count: this.reportCount() });
    return list;
  });

  /** The chosen filter while it is offered (deleting the last "Otras" photo goes back to Todas). */
  readonly activeFilter = computed<PhotoFilter>(() => {
    const f = this.poseFilter();
    return this.filters().some((o) => o.id === f) ? f : 'ALL';
  });

  readonly filtered = computed(() => {
    const f = this.activeFilter();
    return this.photos().filter((p) => this.matches(p, f));
  });

  readonly groups = computed<PhotoGroup[]>(() => {
    const open = this.expanded();
    const weights = this.weights();
    return groupByDay(this.filtered()).map(({ date, photos }) => {
      const { shown, more } = visibleThumbs(photos, open.has(date));
      // Two check-ins the same day (rare): the weight of the last one.
      const reportIds = photos.map((p) => p.reportId).filter((id): id is number => id != null);
      const reportId = reportIds.length ? Math.max(...reportIds) : null;
      const weight = reportId != null ? weights.get(reportId) : undefined;
      const withComment = photos.filter((p) => p.trainerComment?.trim());
      const texts = new Set<string>();
      const comments: PhotoGroup['comments'] = [];
      for (const p of withComment) {
        const text = p.trainerComment!.trim();
        if (texts.has(text)) continue;
        texts.add(text);
        comments.push({ id: p.id, who: '', text });
      }
      // Several different comments: each one says which photo it is about.
      if (comments.length > 1) {
        for (const c of comments) c.who = this.labelOf(photos.find((p) => p.id === c.id)!);
      }
      return {
        date,
        label: this.dayLabel(date),
        photos,
        shown: [...shown],
        more,
        report: reportId == null ? null : weight != null ? `Seguimiento · ${this.kg(weight)} kg` : 'Seguimiento',
        comments,
      };
    });
  });

  /** "48 fotos · desde junio". */
  readonly eyebrow = computed(() => {
    const list = this.photos();
    if (this.loading() || this.loadError()) return 'Tu evolución';
    if (list.length === 0) return 'Sin fotos todavía';
    const oldest = toDate(list.reduce((min, p) => (p.takenOn < min ? p.takenOn : min), list[0].takenOn));
    const thisYear = oldest.getFullYear() === new Date().getFullYear();
    const month = formatDate(oldest, 'MMMM', this.locale) + (thisYear ? '' : ` de ${oldest.getFullYear()}`);
    return list.length === 1 ? `1 foto · ${month}` : `${list.length} fotos · desde ${month}`;
  });

  /** The two photos side by side: the ones picked, or the first and last Frontal. */
  readonly compare = computed<PhotoPair | null>(() => {
    const list = this.photos();
    if (list.length < 2) return null;
    const c = this.chosen();
    if (c) {
      const before = list.find((p) => p.id === c[0]);
      const after = list.find((p) => p.id === c[1]);
      if (before && after && before.id !== after.id) return { before, after };
    }
    return defaultPair(list);
  });

  /** "−4,2 kg · Frontal" under the comparator, when both photos came with a check-in. */
  readonly delta = computed(() => {
    const pair = this.compare();
    if (!pair) return null;
    const d = weightChange(pair, this.weights());
    if (d == null) return null;
    const pose = pair.before.pose === pair.after.pose ? ` · ${this.labelOf(pair.after)}` : '';
    if (d === 0) return { dir: 'flat', icon: 'trending_flat', text: `Mismo peso${pose}` };
    const sign = d < 0 ? '−' : '+';
    return { dir: d < 0 ? 'down' : 'up', icon: d < 0 ? 'trending_down' : 'trending_up', text: `${sign}${this.kg(Math.abs(d))} kg${pose}` };
  });

  readonly dateError = computed(() => {
    const d = this.takenOn();
    if (!d) return 'Indica la fecha de la foto.';
    if (d > this.today) return 'La fecha no puede ser futura.';
    return null;
  });

  constructor() {
    this.load();
    // "Subir foto" from the panel opens the form straight away (the parameter is dropped so going back
    // or reloading doesn't open it again).
    if (this.route.snapshot.queryParamMap.has('subir')) {
      this.openForm();
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  ngOnDestroy(): void {
    this.clearPreview();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    forkJoin({
      photos: this.photoService.findMine(),
      // Without the check-ins the gallery still works (no weights).
      reports: this.reportService.findMine().pipe(catchError(() => of([] as WeeklyReport[]))),
    }).subscribe({
      next: ({ photos, reports }) => {
        this.photos.set(photos);
        this.reports.set(reports);
        this.loading.set(false);
        this.openRequestedComparison();
      },
      error: (err) => {
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar tus fotos.'));
        this.loading.set(false);
      },
    });
  }

  /**
   * "Antes y después" of Mi progreso links here with `?comparar=<before>,<after>`: the comparator shows
   * those two photos (the parameter is dropped so going back or reloading doesn't pick them again).
   */
  private openRequestedComparison(): void {
    const param = this.route.snapshot.queryParamMap.get('comparar');
    if (param === null) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    const ids = param.split(',').map(Number);
    if (ids.length === 2 && ids[0] !== ids[1] && ids.every((id) => this.photos().some((p) => p.id === id))) {
      this.chosen.set([ids[0], ids[1]]);
      this.split.set(50);
    }
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/profile');
  }

  private countFor(filter: PhotoFilter): number {
    return this.photos().filter((p) => this.matches(p, filter)).length;
  }

  private matches(p: ProgressPhoto, f: PhotoFilter): boolean {
    if (f === 'ALL') return true;
    if (f === 'REPORT') return p.reportId != null;
    return p.pose === f;
  }

  /** Pose shown on a photo ("Libre" for the fourth photo of a check-in). */
  labelOf(p: ProgressPhoto): string {
    return poseName(p, this.withPoses());
  }

  setFilter(f: PhotoFilter): void {
    this.poseFilter.set(f);
    // A pose: the comparator shows its first and last photo (when it has two).
    if (f !== 'ALL' && f !== 'REPORT') {
      const pair = pairForPose(this.photos(), f);
      const cur = this.compare();
      if (pair && (cur?.before.id !== pair.before.id || cur?.after.id !== pair.after.id)) {
        this.chosen.set([pair.before.id, pair.after.id]);
        this.split.set(50);
        this.announce.set(`Comparando ${this.describe(pair.before)} y ${this.describe(pair.after)}.`);
      }
    }
  }

  // ── Dates and numbers ───────────────────────────────────────────────────

  /** "8 oct" (this year) or "12 jun 2025". */
  short(iso: string): string {
    const d = toDate(iso);
    const fmt = d.getFullYear() === new Date().getFullYear() ? 'd MMM' : 'd MMM y';
    return formatDate(d, fmt, this.locale).replace('.', '');
  }

  private dayLabel(iso: string): string {
    if (iso === this.today) return `Hoy · ${this.short(iso)}`;
    const y = new Date();
    y.setDate(y.getDate() - 1);
    if (iso === isoDate(y)) return `Ayer · ${this.short(iso)}`;
    return this.short(iso);
  }

  private kg(n: number): string {
    return formatNumber(n, this.locale, '1.0-1');
  }

  /** "Frontal del 8 oct". */
  describe(p: ProgressPhoto): string {
    return `${this.labelOf(p)} del ${this.short(p.takenOn)}`;
  }

  /** Label of the right photo: "Hoy · 8 oct" or "Después · 1 oct". */
  afterTag(p: ProgressPhoto): string {
    return `${p.takenOn === this.today ? 'Hoy' : 'Después'} · ${this.short(p.takenOn)}`;
  }

  // ── Comparator ──────────────────────────────────────────────────────────

  roleOf(p: ProgressPhoto): Role | null {
    const c = this.compare();
    if (!c) return null;
    return c.before.id === p.id ? 'before' : c.after.id === p.id ? 'after' : null;
  }

  /** Puts a photo on one side of the comparator (if it was on the other side, the two swap). */
  setRole(p: ProgressPhoto, role: Role): void {
    const cur = this.compare();
    if (!cur) return;
    let before = cur.before.id;
    let after = cur.after.id;
    if (role === 'before') {
      if (p.id === after) after = before;
      before = p.id;
    } else {
      if (p.id === before) before = after;
      after = p.id;
    }
    this.chosen.set([before, after]);
    this.split.set(50);
    this.closeViewer(false);
    const pair = this.compare()!;
    this.announce.set(`Comparando ${this.describe(pair.before)} y ${this.describe(pair.after)}.`);
    setTimeout(() => this.showComparator());
  }

  /** Scrolls the page's own scroller (not scrollIntoView, which moves the app layer on phones). */
  private showComparator(): void {
    const box = this.cmpBox()?.nativeElement;
    if (!box) return;
    let scroller: HTMLElement | null = this.host.nativeElement.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    if (!scroller) return;
    const r = box.getBoundingClientRect();
    const s = scroller.getBoundingClientRect();
    if (r.top >= s.top && r.bottom <= s.bottom) return;
    scroller.scrollTo?.({ top: scroller.scrollTop + r.top - s.top - 16, behavior: 'smooth' });
  }

  private moveTo(clientX: number): void {
    const box = this.cmpBox()?.nativeElement;
    if (!box) return;
    const r = box.getBoundingClientRect();
    if (r.width <= 0) return;
    const pct = Math.round(((clientX - r.left) / r.width) * 100);
    this.split.set(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, pct)));
  }

  /**
   * Drag with the mouse anywhere, or with the finger sideways (a vertical swipe still scrolls the page;
   * the knob itself never scrolls). A tap moves the divider there.
   */
  onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const onKnob = !!(e.target as HTMLElement | null)?.closest('.knob');
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: e.pointerType === 'mouse' || onKnob };
    if (this.drag.on) {
      this.capture(e);
      if (e.pointerType === 'mouse') e.preventDefault();
      if (!onKnob) this.moveTo(e.clientX);
    }
  }

  onPointerMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (!d.on) {
      const dx = Math.abs(e.clientX - d.x);
      const dy = Math.abs(e.clientY - d.y);
      if (dx < 6 || dx < dy) return;
      d.on = true;
      this.capture(e);
    }
    this.moveTo(e.clientX);
  }

  onPointerUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (!d.on && Math.abs(e.clientY - d.y) < 10) this.moveTo(e.clientX);
    this.drag = null;
  }

  onPointerCancel(): void {
    this.drag = null;
  }

  /** Only the comparator's own capture ends a drag (taking it from the finger's first target also fires this). */
  onLostCapture(e: PointerEvent): void {
    if (e.target === this.cmpBox()?.nativeElement) this.drag = null;
  }

  private capture(e: PointerEvent): void {
    try {
      this.cmpBox()?.nativeElement.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  }

  /** Arrows (5 %), Page Up / Down (10 %), Home and End on the knob. */
  onKnobKey(e: KeyboardEvent): void {
    const steps: Record<string, number> = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -10, PageUp: 10 };
    let next: number;
    if (e.key === 'Home') next = SPLIT_MIN;
    else if (e.key === 'End') next = SPLIT_MAX;
    else if (e.key in steps) next = this.split() + steps[e.key];
    else return;
    e.preventDefault();
    this.split.set(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next)));
  }

  // ── Gallery ─────────────────────────────────────────────────────────────

  expand(g: PhotoGroup): void {
    const firstHidden = g.photos[g.shown.length];
    this.expanded.update((s) => new Set(s).add(g.date));
    // The "+N" tile is gone: focus goes to the first photo that was hidden.
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-photo="${firstHidden?.id}"]`)?.focus());
  }

  thumbLabel(p: ProgressPhoto): string {
    const role = this.roleOf(p);
    const where = role === 'before' ? ', en la comparación como antes' : role === 'after' ? ', en la comparación como después' : '';
    return `${this.describe(p)}${where}. Ver foto`;
  }

  // ── Upload ──────────────────────────────────────────────────────────────

  openForm(): void {
    // With a pose filter on, the new photo starts with that pose.
    const f = this.poseFilter();
    if (f !== 'ALL' && f !== 'REPORT') this.pose.set(f);
    this.showForm.set(true);
    this.uploadError.set(null);
  }

  closeForm(): void {
    if (this.uploading()) return;
    this.showForm.set(false);
    this.resetForm();
  }

  /** The phone photo is resized/converted (JPEG, max 1920 px) before previewing and uploading. */
  readonly preparing = signal(false);

  async onFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const original = input.files?.[0] ?? null;
    input.value = '';
    this.fileError.set(null);
    this.uploadError.set(null);
    this.clearPreview();
    this.file.set(null);
    if (!original) return;
    if (original.type && !original.type.startsWith('image/')) {
      this.fileError.set('Ese archivo no es una imagen.');
      return;
    }
    this.preparing.set(true);
    try {
      const f = await compressImage(original);
      if (f.size > MAX_UPLOAD_BYTES) {
        this.fileError.set('La foto sigue pesando demasiado (máx. 10 MB).');
        return;
      }
      this.file.set(f);
      this.previewUrl.set(URL.createObjectURL(f));
    } catch (e) {
      this.fileError.set(e instanceof UnsupportedImageError ? e.message : 'No se pudo preparar la foto.');
    } finally {
      this.preparing.set(false);
    }
  }

  onDate(event: Event): void {
    this.takenOn.set((event.target as HTMLInputElement).value);
  }

  onPose(event: Event): void {
    this.pose.set((event.target as HTMLSelectElement).value as PhotoPose);
  }

  onNotes(event: Event): void {
    this.notes.set((event.target as HTMLTextAreaElement).value);
  }

  upload(): void {
    const f = this.file();
    if (!f) {
      this.fileError.set('Selecciona una foto.');
      return;
    }
    if (this.dateError() || this.uploading()) return;
    this.uploading.set(true);
    this.uploadError.set(null);
    this.photoService.upload(f, this.takenOn(), this.pose(), this.notes().trim() || null).subscribe({
      next: (photo) => {
        this.uploading.set(false);
        this.photos.update((list) => [photo, ...list]);
        this.notify.success('Foto subida correctamente');
        this.closeForm();
      },
      error: (err) => {
        this.uploading.set(false);
        this.uploadError.set(apiErrorMessage(err, 'No se pudo subir la foto.'));
      },
    });
  }

  private resetForm(): void {
    this.clearPreview();
    this.file.set(null);
    this.takenOn.set(isoDate());
    this.pose.set('FRONT');
    this.notes.set('');
    this.fileError.set(null);
    this.uploadError.set(null);
  }

  private clearPreview(): void {
    const url = this.previewUrl();
    if (url) URL.revokeObjectURL(url);
    this.previewUrl.set(null);
  }

  // ── Viewer ──────────────────────────────────────────────────────────────

  openViewer(p: ProgressPhoto): void {
    this.viewerFrom = p.id;
    this.viewing.set(p);
    setTimeout(() => this.viewerClose()?.nativeElement.focus());
  }

  closeViewer(restoreFocus = true): void {
    if (!this.viewing()) return;
    this.viewing.set(null);
    const id = this.viewerFrom;
    this.viewerFrom = null;
    if (restoreFocus && id != null) {
      setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-photo="${id}"]`)?.focus({ preventScroll: true }));
    }
  }

  onEscape(): void {
    if (this.viewing()) this.closeViewer();
    else if (this.showForm()) this.closeForm();
  }

  /** "Seguimiento · 74,1 kg" for a photo sent with a check-in. */
  reportOf(p: ProgressPhoto): string | null {
    if (p.reportId == null) return null;
    const w = this.weights().get(p.reportId);
    return w != null ? `Seguimiento · ${this.kg(w)} kg` : 'Seguimiento';
  }

  async remove(p: ProgressPhoto): Promise<void> {
    if (!await this.confirmer.ask('¿Eliminar esta foto? No se puede deshacer.')) return;
    this.deletingId.set(p.id);
    this.photoService.deleteMine(p.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.photos.update((list) => list.filter((x) => x.id !== p.id));
        // A photo of the comparator: back to the default pair.
        if (this.chosen()?.includes(p.id)) this.chosen.set(null);
        if (this.viewing()?.id === p.id) this.closeViewer(false);
        this.notify.success('Foto eliminada');
      },
      error: (err) => {
        this.deletingId.set(null);
        this.notify.error(err, 'No se pudo eliminar la foto.');
      },
    });
  }
}
