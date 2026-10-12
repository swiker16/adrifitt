import { Component, ElementRef, OnDestroy, OnInit, computed, effect, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { markOptimized } from '../utils/video-compress';

type RecorderState = 'starting' | 'live' | 'recording' | 'error';
type Facing = 'environment' | 'user';

/** Same as the optimized upload (see video-compress): what is recorded here is uploaded as is. */
export const RECORD_VIDEO_BITRATE = 8_000_000;
/** 2 min at 8 Mbit/s ≈ 120 MB, under the upload limit. */
export const MAX_RECORD_SECONDS = 120;

/** Formats MediaRecorder may produce, best first: MP4 (Safari, recent Chrome) plays everywhere. */
const MIME_TYPES = [
  'video/mp4;codecs=avc1.640028,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export function recordingSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false
    && typeof MediaRecorder !== 'undefined';
}

export function pickMimeType(isSupported: (type: string) => boolean = (t) => MediaRecorder.isTypeSupported(t)): string | null {
  return MIME_TYPES.find((t) => isSupported(t)) ?? null;
}

export interface RecordedVideo {
  file: File;
  durationSeconds: number;
}

/**
 * Records the technique video inside the app at 1080p and up to 60 fps. The phone's quick camera of
 * an `<input capture>` records in low quality on iPhone; recording here keeps the quality of the
 * camera. When the camera can't be opened, `unavailable` lets the page offer the phone's camera instead.
 */
@Component({
  selector: 'app-video-recorder',
  imports: [MatIconModule],
  template: `
    <div class="cam" role="dialog" aria-modal="true" aria-label="Grabar vídeo">
      <div class="cam-top">
        <button type="button" class="cam-btn" (click)="close()" aria-label="Cerrar la cámara"><mat-icon>close</mat-icon></button>
        <div class="cam-title">
          @if (state() === 'recording') {
            <strong class="rec"><span class="rec-dot" aria-hidden="true"></span>{{ elapsedLabel() }}</strong>
            <span>Máximo {{ maxMinutes }} min</span>
          } @else {
            <strong>Grabar vídeo</strong>
            @if (quality()) { <span>{{ quality() }}</span> }
          }
        </div>
        <div class="cam-tools">
          @if (state() === 'live' && canFlip()) {
            <button type="button" class="cam-btn" (click)="flip()" aria-label="Cambiar de cámara" title="Cambiar de cámara">
              <mat-icon>flip_camera_ios</mat-icon>
            </button>
          }
        </div>
      </div>

      <div class="cam-stage">
        @if (state() !== 'error') {
          <video #video class="cam-video" [class.mirror]="facing() === 'user'" playsinline muted autoplay aria-hidden="true"></video>
        }
        @if (state() === 'starting') {
          <div class="cam-msg" role="status"><span class="cam-spin" aria-hidden="true"></span>Abriendo la cámara…</div>
        }
        @if (state() === 'error') {
          <div class="cam-msg" role="alert">
            <mat-icon aria-hidden="true">videocam_off</mat-icon>
            <p>{{ errorText() }}</p>
            <button type="button" class="cam-pill go" (click)="unavailable.emit()">
              <mat-icon aria-hidden="true">videocam</mat-icon>Usar la cámara del móvil
            </button>
          </div>
        }
      </div>

      <div class="cam-bottom">
        @if (state() === 'live' || state() === 'recording') {
          <button type="button" class="cam-shutter" [class.recording]="state() === 'recording'" (click)="toggle()"
                  [attr.aria-label]="state() === 'recording' ? 'Parar la grabación' : 'Empezar a grabar'">
            <span aria-hidden="true"></span>
          </button>
        }
      </div>
    </div>
  `,
  styles: `
    :host { position: fixed; left: 0; right: 0; top: 0; z-index: 1300; display: block; height: var(--app-height, 100dvh); }
    .cam {
      position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden;
      background: var(--ink-950); color: var(--on-dark-1); overscroll-behavior: contain;
      padding: env(safe-area-inset-top, 0px) 0 env(safe-area-inset-bottom, 0px);
    }
    .cam-top { display: flex; align-items: center; gap: 10px; padding: 8px 12px; min-height: 60px; }
    .cam-title { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
    .cam-title strong { font-family: 'Sora', sans-serif; font-size: 1.05rem; letter-spacing: -0.02em; }
    .cam-title span { font-size: 0.78rem; color: var(--on-dark-3); }
    .rec { display: inline-flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
    .rec-dot { width: 10px; height: 10px; border-radius: 50%; background: #ef4444; animation: blink 1s steps(2) infinite; }
    @keyframes blink { 50% { opacity: 0.2; } }
    .cam-tools { display: flex; gap: 6px; min-width: 44px; }
    .cam-btn {
      width: 44px; height: 44px; border-radius: 14px; border: 0; display: grid; place-items: center; cursor: pointer;
      background: color-mix(in srgb, var(--on-dark-1) 10%, transparent); color: var(--on-dark-1);
      mat-icon { font-size: 22px; width: 22px; height: 22px; }
    }
    .cam-stage { position: relative; flex: 1; min-height: 0; display: grid; place-items: center; margin: 0 12px; border-radius: 22px; overflow: hidden; background: var(--ink-900); }
    .cam-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
    .mirror { transform: scaleX(-1); }
    .cam-msg {
      position: relative; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px; text-align: center;
      color: var(--on-dark-2); font-size: 0.92rem; line-height: 1.5;
      mat-icon { font-size: 40px; width: 40px; height: 40px; color: var(--on-dark-4); }
      p { margin: 0; max-width: 300px; }
    }
    .cam-spin {
      width: 28px; height: 28px; border-radius: 50%; border: 3px solid color-mix(in srgb, var(--on-dark-1) 25%, transparent);
      border-top-color: var(--brand-400); animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .cam-bottom { display: flex; align-items: center; justify-content: center; padding: 16px 16px 20px; min-height: 112px; }
    .cam-shutter {
      width: 76px; height: 76px; border-radius: 50%; cursor: pointer; display: grid; place-items: center;
      border: 4px solid var(--on-dark-1); background: transparent; padding: 0;
    }
    .cam-shutter span { width: 58px; height: 58px; border-radius: 50%; background: #ef4444; transition: all 0.2s var(--ease); }
    .cam-shutter.recording span { width: 28px; height: 28px; border-radius: 6px; }
    .cam-pill {
      min-height: 52px; padding: 0 22px; border-radius: 18px; border: 0; cursor: pointer; white-space: nowrap;
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; font: inherit; font-weight: 700;
      background: var(--brand-gradient); color: #fff;
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
    }
    :focus-visible { box-shadow: 0 0 0 3px var(--brand-400); outline: none; }
  `,
})
export class VideoRecorder implements OnInit, OnDestroy {
  readonly recorded = output<RecordedVideo>();
  readonly closed = output<void>();
  /** The camera can't be used here: the page falls back to the phone's own camera. */
  readonly unavailable = output<void>();

  readonly maxMinutes = MAX_RECORD_SECONDS / 60;
  readonly state = signal<RecorderState>('starting');
  readonly facing = signal<Facing>('environment');
  readonly canFlip = signal(false);
  readonly errorText = signal('');
  readonly elapsed = signal(0);
  /** "1080p · 60 fps", as the camera actually gives it. */
  readonly quality = signal<string | null>(null);
  readonly elapsedLabel = computed(() => {
    const s = this.elapsed();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly stream = signal<MediaStream | null>(null);
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private tick?: ReturnType<typeof setInterval>;
  private attempt = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      const el = this.video()?.nativeElement;
      if (el) el.srcObject = this.stream();
    });
  }

  ngOnInit(): void {
    void this.start();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopTimer();
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.ondataavailable = null;
      this.recorder.onstop = null;
      this.recorder.stop();
    }
    this.stopStream();
  }

  private async start(): Promise<void> {
    const attempt = ++this.attempt;
    this.stopStream();
    this.state.set('starting');
    if (!recordingSupported()) {
      this.fail('Este navegador no deja grabar dentro de la app.');
      return;
    }
    const video: MediaTrackConstraints = {
      facingMode: { ideal: this.facing() },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: 60 },
    };
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch (e) {
        // No microphone (or no permission for it): record without sound rather than not at all.
        if ((e as { name?: string } | null)?.name === 'OverconstrainedError') throw e;
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      }
      if (this.destroyed || attempt !== this.attempt) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream.set(stream);
      const settings = stream.getVideoTracks()[0]?.getSettings();
      if (settings?.width && settings.height) {
        const fps = settings.frameRate ? ` · ${Math.round(settings.frameRate)} fps` : '';
        this.quality.set(`${Math.min(settings.width, settings.height)}p${fps}`);
      }
      this.state.set('live');
      navigator.mediaDevices.enumerateDevices?.()
        .then((list) => this.canFlip.set(list.filter((d) => d.kind === 'videoinput').length > 1))
        .catch(() => undefined);
    } catch (e) {
      if (this.destroyed || attempt !== this.attempt) return;
      const name = (e as { name?: string } | null)?.name;
      this.fail(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'No has dado permiso para usar la cámara.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No hay ninguna cámara disponible en este dispositivo.'
            : 'No se ha podido abrir la cámara (puede que la esté usando otra app).',
      );
    }
  }

  private fail(reason: string): void {
    this.errorText.set(`${reason} Puedes grabarlo con la cámara del móvil.`);
    this.state.set('error');
  }

  flip(): void {
    this.facing.set(this.facing() === 'user' ? 'environment' : 'user');
    void this.start();
  }

  toggle(): void {
    if (this.state() === 'recording') this.stop();
    else this.record();
  }

  private record(): void {
    const stream = this.stream();
    if (!stream) return;
    const mimeType = pickMimeType();
    try {
      this.recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: RECORD_VIDEO_BITRATE,
        audioBitsPerSecond: 128_000,
      });
    } catch {
      this.fail('Este navegador no deja grabar dentro de la app.');
      return;
    }
    this.chunks = [];
    this.recorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onstop = () => this.finish();
    this.recorder.start(1000);
    this.startedAt = Date.now();
    this.elapsed.set(0);
    this.state.set('recording');
    this.tick = setInterval(() => {
      const seconds = Math.floor((Date.now() - this.startedAt) / 1000);
      this.elapsed.set(seconds);
      if (seconds >= MAX_RECORD_SECONDS) this.stop();
    }, 250);
  }

  private stop(): void {
    this.stopTimer();
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
  }

  private finish(): void {
    const type = (this.recorder?.mimeType || this.chunks[0]?.type || 'video/mp4').split(';')[0];
    const seconds = Math.max(1, Math.round((Date.now() - this.startedAt) / 1000));
    const blob = new Blob(this.chunks, { type });
    this.chunks = [];
    this.recorder = null;
    this.stopStream();
    if (blob.size === 0) {
      this.fail('No se ha grabado nada.');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    const file = new File([blob], `tecnica-${stamp}.${type === 'video/webm' ? 'webm' : 'mp4'}`, { type });
    // Already recorded at the upload quality: no need to re-encode it.
    markOptimized(file);
    this.recorded.emit({ file, durationSeconds: seconds });
  }

  close(): void {
    this.closed.emit();
  }

  private stopTimer(): void {
    clearInterval(this.tick);
    this.tick = undefined;
  }

  private stopStream(): void {
    this.stream()?.getTracks().forEach((t) => t.stop());
    this.stream.set(null);
  }
}
