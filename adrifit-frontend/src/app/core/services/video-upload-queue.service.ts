import { HttpEventType } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { EMPTY, Subject, Subscription, concatMap } from 'rxjs';
import { MAX_VIDEO_MB } from '../../shared/components/video-upload-dialog';
import { TechniqueVideo, VideoUpload } from '../../shared/models/video.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { optimizeVideo } from '../../shared/utils/video-compress';
import { NotifyService } from './notify.service';
import { VideoService } from './video.service';

/** A technique video the client is sending: listed in «Técnica» and in the floating indicator. */
export interface PendingUpload {
  key: number;
  upload: VideoUpload;
  /** Kept in the document (hidden) until the upload ends: see QueuedVideoUpload. */
  picker: HTMLInputElement | null;
  loaded: number;
  /** All sent, waiting for the server's answer. */
  processing: boolean;
  /** Percent of the re-encoding done before uploading (see optimizeVideo), or null when not optimizing. */
  optimizing: number | null;
  error: string | null;
  /** Failed because the connection dropped (e.g. the phone was locked): retried when the app is back. */
  autoRetry: boolean;
}

/**
 * Uploads the client's technique videos in the background of the whole app, not of the «Técnica»
 * page: the client can go to any other screen while they are sent, and the page shows them again
 * when they come back.
 *
 * Phones stop web apps (and their uploads) when the screen locks or another app is opened. So while
 * something is uploading the screen is kept on (Wake Lock), and an upload cut by the connection is
 * started again on its own as soon as the app is open again.
 */
@Injectable({ providedIn: 'root' })
export class VideoUploadQueueService {
  private readonly videoService = inject(VideoService);
  private readonly notify = inject(NotifyService);
  private readonly document = inject(DOCUMENT);

  readonly uploads = signal<PendingUpload[]>([]);
  readonly active = computed(() => this.uploads().filter((u) => !u.error));
  /** Overall progress of what is still running (0–100), for the floating indicator. */
  readonly percent = computed(() => {
    const list = this.active();
    if (!list.length) return 0;
    return Math.round(list.reduce((sum, u) => sum + percentOf(u), 0) / list.length);
  });

  /** Each video the server has accepted, for the «Técnica» page to add to its list. */
  readonly completed = new Subject<TechniqueVideo>();
  /** Short texts for screen readers ("Subiendo…", "No se pudo…"). */
  readonly announcements = new Subject<string>();

  private readonly subs = new Map<number, Subscription>();
  private nextKey = 1;
  private holder: HTMLElement | null = null;
  private wakeLock: { release(): Promise<void> } | null = null;
  private listening = false;

  enqueue(upload: VideoUpload, picker: HTMLInputElement | null): void {
    // The picker must stay in the document until the upload ends: it leaves the dialog for a hidden
    // holder of the app (not of the page, so changing screens doesn't drop it).
    if (picker) this.pickerHolder().appendChild(picker);
    const item: PendingUpload = {
      key: this.nextKey++, upload, picker, loaded: 0, processing: false, optimizing: null, error: null, autoRetry: false,
    };
    this.uploads.update((list) => [item, ...list]);
    this.listen();
    this.announcements.next(`Subiendo el vídeo de ${upload.exerciseName}. Puedes seguir usando la app.`);
    this.start(item.key);
  }

  retry(key: number): void {
    const item = this.find(key);
    if (!item) return;
    this.start(key);
    this.announcements.next(`Reintentando el vídeo de ${item.upload.exerciseName}.`);
  }

  /** Stops an upload (or drops a failed one). */
  cancel(key: number): void {
    const item = this.find(key);
    if (!item) return;
    this.subs.get(key)?.unsubscribe();
    this.subs.delete(key);
    this.releasePicker(item);
    this.uploads.update((list) => list.filter((u) => u.key !== key));
    this.announcements.next(item.error ? 'Vídeo descartado.' : 'Subida cancelada.');
    this.syncWakeLock();
  }

  private start(key: number): void {
    const item = this.find(key);
    if (!item) return;
    this.subs.get(key)?.unsubscribe();
    this.patch(key, { loaded: 0, processing: false, optimizing: 0, error: null, autoRetry: false });
    this.syncWakeLock();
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
          const size = this.find(key)?.upload.file.size ?? 0;
          const total = event.total ?? size;
          this.patch(key, { loaded: Math.min(event.loaded, size), processing: event.loaded >= total });
        } else if (event.type === HttpEventType.Response && event.body) {
          this.finish(key, event.body);
        }
      },
      error: (err) => {
        this.subs.delete(key);
        // status 0: no answer at all (connection lost, app sent to the background…).
        const dropped = !err?.status;
        const message = err?.status === 413
          ? `El vídeo supera el máximo de ${MAX_VIDEO_MB} MB.`
          : dropped
            ? 'Se cortó la conexión. Se reintentará al volver a la app.'
            : apiErrorMessage(err, 'No se pudo enviar. Revisa tu conexión.');
        this.patch(key, { processing: false, optimizing: null, error: message, autoRetry: dropped });
        this.announcements.next(`No se pudo subir el vídeo de ${item.upload.exerciseName}.`);
        this.syncWakeLock();
        // Cut while the app was still open (e.g. no coverage for a moment): try once more shortly.
        if (dropped && this.document.visibilityState === 'visible') {
          setTimeout(() => this.resumeDropped(), 4000);
        }
      },
    });
    this.subs.set(key, sub);
  }

  private finish(key: number, video: TechniqueVideo): void {
    this.subs.delete(key);
    const item = this.find(key);
    if (item) this.releasePicker(item);
    this.uploads.update((list) => list.filter((u) => u.key !== key));
    this.completed.next(video);
    this.notify.success('Vídeo enviado. Adri te dirá cómo mejorar la técnica.');
    this.syncWakeLock();
  }

  /** Starts again the uploads that the connection cut (only once each, then the client decides). */
  private resumeDropped(): void {
    if (this.document.visibilityState !== 'visible') return;
    for (const u of this.uploads()) {
      if (u.error && u.autoRetry) {
        this.patch(u.key, { autoRetry: false });
        this.start(u.key);
      }
    }
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    const win = this.document.defaultView;
    this.document.addEventListener('visibilitychange', () => {
      if (this.document.visibilityState !== 'visible') return;
      // The screen lock is released when the app is hidden: take it again.
      this.syncWakeLock();
      this.resumeDropped();
    });
    win?.addEventListener('online', () => this.resumeDropped());
    // Closing or reloading the app does cancel the uploads: browsers that can, ask first.
    win?.addEventListener('beforeunload', (event) => {
      if (this.active().length > 0) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  /** Keeps the screen on while uploading, so the phone doesn't lock (and stop the upload) halfway. */
  private syncWakeLock(): void {
    const wanted = this.active().length > 0;
    const nav = this.document.defaultView?.navigator as (Navigator & {
      wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void>; addEventListener(t: string, f: () => void): void }> };
    }) | undefined;
    if (!wanted) {
      const lock = this.wakeLock;
      this.wakeLock = null;
      void lock?.release().catch(() => undefined);
      return;
    }
    if (this.wakeLock || !nav?.wakeLock || this.document.visibilityState !== 'visible') return;
    nav.wakeLock.request('screen').then((lock) => {
      if (this.active().length === 0) {
        void lock.release().catch(() => undefined);
        return;
      }
      this.wakeLock = lock;
      lock.addEventListener('release', () => {
        if (this.wakeLock === lock) this.wakeLock = null;
      });
    }).catch(() => undefined);
  }

  private pickerHolder(): HTMLElement {
    if (!this.holder || !this.holder.isConnected) {
      this.holder = this.document.createElement('div');
      this.holder.hidden = true;
      this.holder.setAttribute('data-video-pickers', '');
      this.document.body.appendChild(this.holder);
    }
    return this.holder;
  }

  private find(key: number): PendingUpload | undefined {
    return this.uploads().find((u) => u.key === key);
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
}

/** Progress of one upload: the re-encoding while optimizing, then the bytes sent. */
export function percentOf(item: PendingUpload): number {
  if (item.optimizing != null) return item.optimizing;
  const size = item.upload.file.size || 1;
  return Math.min(100, Math.round((item.loaded / size) * 100));
}
