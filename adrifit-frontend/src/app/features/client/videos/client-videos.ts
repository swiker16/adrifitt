import { HttpEventType } from '@angular/common/http';
import { Location } from '@angular/common';
import {
  Component, ElementRef, HostListener, Injector, OnDestroy, OnInit, afterNextRender, computed, inject, signal, viewChild,
  viewChildren,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { EMPTY, Subscription, concatMap } from 'rxjs';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { VideoService } from '../../../core/services/video.service';
import { WorkoutService } from '../../../core/services/workout.service';
import { VideoPlayer } from '../../../shared/components/video-player';
import { DemoVideoButton } from '../../../shared/components/demo-video-button';
import { MAX_VIDEO_MB, QueuedVideoUpload, VideoUploadDialog } from '../../../shared/components/video-upload-dialog';
import { TechniqueVideo, VideoUpload } from '../../../shared/models/video.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { optimizeVideo } from '../../../shared/utils/video-compress';
import { RoutineDemo, VideoFilter, duration, routineDemos, matchesFilter, rowMeta, summary, uploadedLabel, videoStatus, whenLabel } from './video-utils';
import { ConfirmService } from '../../../core/services/confirm.service';

/** A video being sent in the background: shown in the list with its progress. */
interface PendingUpload {
  key: number;
  upload: VideoUpload;
  /** Kept in the page (hidden) until the upload ends: see QueuedVideoUpload. */
  picker: HTMLInputElement | null;
  loaded: number;
  /** All sent, waiting for the server's answer. */
  processing: boolean;
  /** Percent of the re-encoding done before uploading (see optimizeVideo), or null when not optimizing. */
  optimizing: number | null;
  error: string | null;
}

/** Width of the "Eliminar" button that a swipe uncovers behind a row. */
const REVEAL_PX = 92;
const LONG_PRESS_MS = 500;

/** Technique videos: send your execution for correction and watch the trainer's demonstrations. */
@Component({
  selector: 'app-client-videos',
  imports: [MatIconModule, VideoPlayer, VideoUploadDialog, DemoVideoButton],
  templateUrl: './client-videos.html',
  styleUrl: './client-videos.scss',
})
export class ClientVideos implements OnInit, OnDestroy {
  private readonly videoService = inject(VideoService);
  private readonly confirmer = inject(ConfirmService);
  private readonly workoutService = inject(WorkoutService);
  private readonly notify = inject(NotifyService);
  private readonly dashboard = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Opened from another screen of the app: "back" returns there (otherwise to Perfil). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  readonly videos = signal<TechniqueVideo[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<VideoFilter>('ALL');
  readonly exercises = signal<string[]>([]);
  /** The trainer's demonstration of each exercise of the routine (those that have one), to watch them all here. */
  readonly demos = signal<RoutineDemo[]>([]);
  readonly showUpload = signal(false);
  readonly initialExercise = signal<string | null>(null);
  readonly deletingId = signal<number | null>(null);
  readonly uploads = signal<PendingUpload[]>([]);
  /** Row opened (player + note / correction). */
  readonly openId = signal<number | null>(null);
  /** The highlighted video is playing (its poster is replaced by the player). */
  readonly featuredPlaying = signal(false);
  /** Own video whose "Eliminar" is uncovered (swipe, long press, right click or the Delete key). */
  readonly menuId = signal<number | null>(null);
  /** Row being dragged sideways and how far (px, ≤ 0). */
  readonly drag = signal<{ id: number; dx: number } | null>(null);
  readonly announce = signal('');
  /** Phones: the delete hint talks about holding / swiping instead of the right click. */
  readonly touch = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  private readonly players = viewChildren(VideoPlayer);
  private readonly holder = viewChild<ElementRef<HTMLElement>>('pickerHold');
  private readonly subs = new Map<number, Subscription>();
  private nextKey = 1;

  readonly mineCount = computed(() => this.videos().filter((v) => v.source === 'CLIENT').length + this.uploads().length);
  readonly trainerCount = computed(() => this.videos().filter((v) => v.source === 'TRAINER').length);
  readonly totalCount = computed(() => this.videos().length + this.uploads().length);
  readonly eyebrow = computed(() => summary(this.videos()));
  readonly hasOwn = computed(() => this.videos().some((v) => v.source === 'CLIENT'));
  readonly activeUploads = computed(() => this.uploads().filter((u) => !u.error).length);

  readonly visible = computed(() => this.videos().filter((v) => matchesFilter(v, this.filter())));
  /** What is new, big at the top: the first unseen video of the filter. */
  readonly featured = computed(() => this.visible().find((v) => v.unseen) ?? null);
  readonly rest = computed(() => {
    const f = this.featured();
    return this.visible().filter((v) => v !== f);
  });
  readonly visibleUploads = computed(() => (this.filter() === 'TRAINER' ? [] : this.uploads()));

  readonly status = videoStatus;
  readonly duration = duration;
  readonly rowMeta = rowMeta;
  readonly whenLabel = whenLabel;

  // ── Gestures on the rows ─────────────────────────────────────────────────
  private press: { id: number; x: number; y: number; base: number; timer: ReturnType<typeof setTimeout> | null; moved: boolean } | null = null;
  /** A long press or a swipe ends with a click that must not open the row. */
  private swallowClick = false;

  ngOnInit(): void {
    this.load();
    this.workoutService.getMyWorkout().subscribe({
      next: (cw) => {
        const list = cw?.workout?.exercises ?? [];
        this.exercises.set([...new Set(list.map((e) => e.exerciseName))]);
        this.demos.set(routineDemos(list));
      },
      error: () => undefined,
    });
    // Deep link from "Mi rutina": /client/videos?exercise=Sentadilla opens the form prefilled.
    const exercise = this.route.snapshot.queryParamMap.get('exercise');
    if (exercise) {
      this.openUpload(exercise);
      void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    }
  }

  ngOnDestroy(): void {
    // Leaving the page (after confirming) cancels what is still uploading.
    for (const s of this.subs.values()) s.unsubscribe();
    this.subs.clear();
    for (const u of this.uploads()) this.releasePicker(u);
    this.cancelPress();
    this.resize?.disconnect();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.videoService.findMine().subscribe({
      next: (list) => {
        this.videos.set(list);
        this.loading.set(false);
        // The highlight stays for this visit; next time they are no longer "new".
        if (list.some((v) => v.unseen)) {
          this.videoService.markSeen().subscribe({ next: () => this.dashboard.notifyChanged(), error: () => undefined });
        }
      },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar tus vídeos.'));
      },
    });
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else void this.router.navigateByUrl('/client/profile');
  }

  setFilter(f: VideoFilter): void {
    this.filter.set(f);
    this.featuredPlaying.set(false);
    this.menuId.set(null);
  }

  // ── Leaving while uploading ─────────────────────────────────────────────

  /** Route guard: leaving the page cancels the uploads, so ask first. */
  async canLeave(): Promise<boolean> {
    const n = this.activeUploads();
    if (n === 0) return true;
    return this.confirmer.ask(n === 1
      ? 'Todavía se está subiendo un vídeo. Si sales de la página, se cancelará la subida. ¿Salir igualmente?'
      : `Todavía se están subiendo ${n} vídeos. Si sales de la página, se cancelarán las subidas. ¿Salir igualmente?`);
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.activeUploads() > 0) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  // ── Upload in the background ────────────────────────────────────────────

  openUpload(exercise: string | null = null): void {
    this.initialExercise.set(exercise);
    this.showUpload.set(true);
  }

  onQueued({ upload, picker }: QueuedVideoUpload): void {
    // The picker leaves the dialog for the page's hidden holder before the dialog goes away.
    if (picker) this.holder()?.nativeElement.appendChild(picker);
    this.showUpload.set(false);
    if (this.filter() === 'TRAINER') this.filter.set('ALL');
    const item: PendingUpload = { key: this.nextKey++, upload, picker, loaded: 0, processing: false, optimizing: null, error: null };
    this.uploads.update((list) => [item, ...list]);
    this.say(`Subiendo el vídeo de ${upload.exerciseName}. Puedes seguir usando la página.`);
    this.start(item.key);
  }

  private start(key: number): void {
    const item = this.uploads().find((u) => u.key === key);
    if (!item) return;
    this.patch(key, { loaded: 0, processing: false, optimizing: 0, error: null });
    const sub = optimizeVideo(item.upload.file).pipe(
      concatMap((step) => {
        if (step.type === 'progress') {
          this.patch(key, { optimizing: step.progress });
          return EMPTY;
        }
        // The smaller file replaces the original, so a retry uploads it without optimizing again.
        const upload = { ...item.upload, file: step.file };
        this.patch(key, { upload, optimizing: null });
        return this.videoService.uploadMine(upload);
      }),
    ).subscribe({
      next: (event) => {
        if (event.type === HttpEventType.UploadProgress) {
          const size = this.uploads().find((u) => u.key === key)?.upload.file.size ?? 0;
          const total = event.total ?? size;
          const done = event.loaded >= total;
          this.patch(key, { loaded: Math.min(event.loaded, size), processing: done });
        } else if (event.type === HttpEventType.Response && event.body) {
          this.finish(key, event.body);
        }
      },
      error: (err) => {
        this.subs.delete(key);
        const message = err?.status === 413
          ? `El vídeo supera el máximo de ${MAX_VIDEO_MB} MB.`
          : apiErrorMessage(err, 'No se pudo enviar. Revisa tu conexión.');
        this.patch(key, { processing: false, optimizing: null, error: message });
        this.say(`No se pudo subir el vídeo de ${item.upload.exerciseName}.`);
      },
    });
    this.subs.set(key, sub);
  }

  private finish(key: number, video: TechniqueVideo): void {
    this.subs.delete(key);
    const item = this.uploads().find((u) => u.key === key);
    if (item) this.releasePicker(item);
    this.uploads.update((list) => list.filter((u) => u.key !== key));
    this.videos.update((list) => [video, ...list]);
    this.notify.success('Vídeo enviado. Adri te dirá cómo mejorar la técnica.');
  }

  retry(item: PendingUpload): void {
    this.start(item.key);
    this.say(`Reintentando el vídeo de ${item.upload.exerciseName}.`);
  }

  /** ✕ of an upload: cancels it (asking first while it is still uploading) or drops a failed one. */
  async cancelUpload(item: PendingUpload): Promise<void> {
    if (!item.error && !await this.confirmer.ask(`¿Cancelar la subida de «${item.upload.exerciseName}»?`, { confirmText: 'Cancelar la subida', cancelText: 'Seguir subiendo' })) return;
    this.subs.get(item.key)?.unsubscribe();
    this.subs.delete(item.key);
    this.releasePicker(item);
    this.uploads.update((list) => list.filter((u) => u.key !== item.key));
    this.say(item.error ? 'Vídeo descartado.' : 'Subida cancelada.');
  }

  uploadLabel(item: PendingUpload): string {
    if (item.optimizing != null) return `Preparando el vídeo · ${item.optimizing} %`;
    if (item.processing) return 'Procesando…';
    return `Subiendo · ${uploadedLabel(item.loaded, item.upload.file.size)}`;
  }

  uploadPercent(item: PendingUpload): number {
    if (item.optimizing != null) return item.optimizing;
    const size = item.upload.file.size || 1;
    return Math.min(100, Math.round((item.loaded / size) * 100));
  }

  private patch(key: number, changes: Partial<PendingUpload>): void {
    this.uploads.update((list) => list.map((u) => (u.key === key ? { ...u, ...changes } : u)));
  }

  private releasePicker(item: PendingUpload): void {
    if (!item.picker) return;
    item.picker.value = '';
    item.picker.remove();
    item.picker = null;
  }

  // ── Watching ────────────────────────────────────────────────────────────

  playFeatured(v: TechniqueVideo): void {
    this.featuredPlaying.set(true);
    this.startPlayer(v.id);
  }

  toggle(v: TechniqueVideo): void {
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    if (this.menuId() != null) {
      this.menuId.set(null);
      return;
    }
    if (this.openId() === v.id) {
      this.openId.set(null);
      return;
    }
    this.openId.set(v.id);
    this.startPlayer(v.id);
    afterNextRender(() => this.follow(this.host.nativeElement.querySelector<HTMLElement>(`#vd-${v.id}`)), { injector: this.injector });
  }

  private resize?: ResizeObserver;

  /** Keeps the opened row in view for a moment: the player grows when the video turns out to be vertical. */
  private follow(el: HTMLElement | null): void {
    this.resize?.disconnect();
    if (!el) return;
    this.bringIntoView(el);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => this.bringIntoView(el));
    ro.observe(el);
    this.resize = ro;
    setTimeout(() => ro.disconnect(), 4000);
  }

  /**
   * The opened player may fall under the bottom menu: scroll the page's own scroller just enough
   * (scrollIntoView would also move the app layer on iPhone).
   */
  private bringIntoView(el: HTMLElement | null): void {
    if (!el) return;
    let scroller = el.parentElement;
    while (scroller && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) {
      scroller = scroller.parentElement;
    }
    const target = scroller ?? document.scrollingElement;
    if (!target) return;
    const r = el.getBoundingClientRect();
    const nav = document.querySelector('.bottom-nav')?.getBoundingClientRect();
    const bottom = (nav && nav.height > 0 ? nav.top : innerHeight) - 12;
    const row = (el.previousElementSibling as HTMLElement | null)?.getBoundingClientRect() ?? r;
    const by = Math.min(r.bottom - bottom, row.top - 120);
    if (by > 0) target.scrollBy({ top: by, behavior: 'smooth' });
  }

  /** The tap that opened the video also starts it (its streaming link is asked for now). */
  private startPlayer(id: number): void {
    afterNextRender(() => {
      const player = this.players().find((p) => p.videoId() === id);
      if (player && !player.src() && !player.loading()) void player.play();
    }, { injector: this.injector });
  }

  // ── Deleting an own video: swipe left, hold, right click or Delete ─────

  onPointerDown(event: PointerEvent, v: TechniqueVideo): void {
    if (v.source !== 'CLIENT' || event.button !== 0) return;
    const base = this.menuId() === v.id ? -REVEAL_PX : 0;
    this.cancelPress();
    this.press = {
      id: v.id, x: event.clientX, y: event.clientY, base, moved: false,
      timer: event.pointerType === 'mouse' ? null : setTimeout(() => this.longPress(v), LONG_PRESS_MS),
    };
  }

  onPointerMove(event: PointerEvent): void {
    const p = this.press;
    if (!p) return;
    const dx = event.clientX - p.x;
    const dy = event.clientY - p.y;
    if (!p.moved) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      this.clearTimer();
      // A vertical move is the page scrolling: let it be.
      if (Math.abs(dy) >= Math.abs(dx) || event.pointerType === 'mouse') {
        this.press = null;
        return;
      }
      p.moved = true;
      (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    }
    this.drag.set({ id: p.id, dx: Math.max(-REVEAL_PX - 24, Math.min(0, p.base + dx)) });
  }

  onPointerUp(): void {
    const p = this.press;
    this.clearTimer();
    this.press = null;
    const d = this.drag();
    if (!p?.moved || !d) return;
    this.swallowClick = true;
    setTimeout(() => (this.swallowClick = false), 400);
    this.drag.set(null);
    this.menuId.set(d.dx < -REVEAL_PX / 2 ? d.id : null);
  }

  onPointerCancel(): void {
    this.cancelPress();
    this.drag.set(null);
  }

  /** Right click, the context-menu key or (Android) a long press. */
  onContextMenu(event: Event, v: TechniqueVideo): void {
    if (v.source !== 'CLIENT') return;
    event.preventDefault();
    this.cancelPress();
    this.reveal(v, !(event instanceof PointerEvent) || (event as PointerEvent).pointerType !== 'touch');
  }

  onRowKey(event: KeyboardEvent, v: TechniqueVideo): void {
    if (event.key === 'Escape' && this.menuId() === v.id) {
      this.menuId.set(null);
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && v.source === 'CLIENT') {
      event.preventDefault();
      this.reveal(v, true);
    }
  }

  private longPress(v: TechniqueVideo): void {
    if (!this.press || this.press.moved) return;
    this.press = null;
    this.swallowClick = true;
    setTimeout(() => (this.swallowClick = false), 700);
    navigator.vibrate?.(10);
    this.reveal(v, false);
  }

  private reveal(v: TechniqueVideo, focus: boolean): void {
    this.menuId.set(v.id);
    this.say(`Eliminar el vídeo de ${v.exerciseName}: botón disponible.`);
    if (focus) {
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-del="${v.id}"]`)?.focus(), { injector: this.injector });
    }
  }

  /** A tap anywhere else hides the uncovered "Eliminar". */
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    const id = this.menuId();
    if (id == null) return;
    const target = event.target as Element | null;
    if (!target?.closest(`[data-row="${id}"]`)) this.menuId.set(null);
  }

  offset(v: TechniqueVideo): number {
    const d = this.drag();
    if (d?.id === v.id) return d.dx;
    return this.menuId() === v.id ? -REVEAL_PX : 0;
  }

  private clearTimer(): void {
    if (this.press?.timer) clearTimeout(this.press.timer);
    if (this.press) this.press.timer = null;
  }

  private cancelPress(): void {
    this.clearTimer();
    this.press = null;
  }

  async remove(video: TechniqueVideo): Promise<void> {
    if (!await this.confirmer.ask(`¿Eliminar el vídeo de «${video.exerciseName}»?`)) return;
    this.deletingId.set(video.id);
    this.videoService.delete(video.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.menuId.set(null);
        if (this.openId() === video.id) this.openId.set(null);
        if (this.featured() === video) this.featuredPlaying.set(false);
        this.videos.update((list) => list.filter((v) => v.id !== video.id));
        this.notify.success('Vídeo eliminado');
      },
      error: (err) => {
        this.deletingId.set(null);
        this.notify.error(err, 'No se pudo eliminar el vídeo.');
      },
    });
  }

  private say(text: string): void {
    this.announce.set('');
    setTimeout(() => this.announce.set(text), 30);
  }
}
