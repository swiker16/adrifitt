import { Component, ElementRef, HostListener, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../../../core/config/api.config';
import { VideoService } from '../../../core/services/video.service';

/** A frame of a phone recording (30 fps): what «,» and «.» move. */
const FRAME = 1 / 30;

/**
 * Player to correct a technique video: vertical (phone recordings are), half speed and frame by
 * frame (buttons and the «,» / «.» keys, like the usual video tools). The signed link is asked for
 * when the video is shown; only its metadata is loaded until the trainer presses play.
 */
@Component({
  selector: 'app-review-player',
  imports: [MatIconModule],
  template: `
    <div class="pl" role="group" [attr.aria-label]="'Vídeo: ' + label()">
      @if (src(); as url) {
        <video #video [src]="url" playsinline preload="metadata" tabindex="-1"
               (loadedmetadata)="onMeta()" (timeupdate)="onTime()" (seeked)="onTime()" (play)="playing.set(true)"
               (pause)="playing.set(false)" (ended)="playing.set(false)" (error)="onError()" (click)="toggle()"></video>
      }

      <div class="top" aria-hidden="true">
        <span>{{ orientation() }}{{ total() ? ' · ' + format(total()) : '' }}</span>
        @if (position(); as p) { <span>{{ p }}</span> }
      </div>

      @if (!started()) {
        <button type="button" class="big" (click)="toggle()" [disabled]="loading() || !!error()"
                [attr.aria-label]="'Reproducir vídeo: ' + label()">
          <mat-icon>{{ loading() ? 'hourglass_top' : 'play_arrow' }}</mat-icon>
        </button>
      }

      <div class="ctrl">
        <input type="range" class="scrub" min="0" [max]="total() || 0" step="0.01" [value]="time()"
               [style.--p]="progress() + '%'" [disabled]="!ready()" (input)="seek($event)"
               aria-label="Posición del vídeo" [attr.aria-valuetext]="format(time()) + ' de ' + format(total())" />
        <div class="cbtn">
          <span class="grp">
            <button type="button" class="cb" (click)="step(-1)" [disabled]="!ready()" aria-label="Fotograma anterior (tecla ,)" title="Fotograma anterior ( , )">
              <mat-icon>skip_previous</mat-icon>
            </button>
            <button type="button" class="cb" (click)="toggle()" [disabled]="loading() || !!error()" [attr.aria-label]="playing() ? 'Pausar' : 'Reproducir'">
              <mat-icon>{{ playing() ? 'pause' : 'play_arrow' }}</mat-icon>
            </button>
            <button type="button" class="cb" (click)="step(1)" [disabled]="!ready()" aria-label="Fotograma siguiente (tecla .)" title="Fotograma siguiente ( . )">
              <mat-icon>skip_next</mat-icon>
            </button>
            <span class="tm">{{ format(time()) }} / {{ format(total()) }}</span>
          </span>
          <span class="spd" role="group" aria-label="Velocidad">
            <button type="button" [class.on]="rate() === 1" [attr.aria-pressed]="rate() === 1" (click)="setRate(1)"><span>1×</span></button>
            <button type="button" [class.on]="rate() === 0.5" [attr.aria-pressed]="rate() === 0.5" (click)="setRate(0.5)" aria-label="0,5× (cámara lenta)"><span>0,5×</span></button>
          </span>
        </div>
      </div>
    </div>
    @if (error()) {
      <p class="err" role="alert">
        <mat-icon>info</mat-icon>
        <span>{{ error() }}
          @if (downloadUrl()) { <a [href]="downloadUrl()">Descargar el vídeo</a> }
          @else { <button type="button" class="retry" (click)="load()">Reintentar</button> }
        </span>
      </p>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .pl {
      position: relative; height: 100%; min-height: 0; border-radius: var(--radius); overflow: hidden; isolation: isolate;
      background: linear-gradient(180deg, color-mix(in srgb, var(--ink-800) 82%, var(--on-dark-4)), var(--ink-900));
      color: var(--on-dark-1);
    }
    video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; background: transparent; cursor: pointer; }
    .top { position: absolute; z-index: 1; top: 10px; left: 10px; right: 10px; display: flex; justify-content: space-between; gap: 8px; pointer-events: none; }
    .top span {
      font-size: 11px; font-weight: 700; line-height: 1.5; color: var(--on-dark-1); white-space: nowrap;
      background: color-mix(in srgb, var(--ink-950) 45%, transparent); border-radius: 8px; padding: 3px 8px;
    }
    .big {
      position: absolute; z-index: 1; left: 50%; top: 46%; transform: translate(-50%, -50%);
      width: 64px; height: 64px; border-radius: 50%; border: 0; cursor: pointer; display: grid; place-items: center;
      background: var(--brand-gradient); color: var(--on-dark-1); box-shadow: var(--brand-glow); transition: transform .15s;
    }
    .big:hover:not(:disabled) { transform: translate(-50%, -50%) scale(1.06); }
    .big:disabled { cursor: default; opacity: .85; }
    .big mat-icon { font-size: 36px; width: 36px; height: 36px; }
    .ctrl {
      position: absolute; z-index: 1; left: 10px; right: 10px; bottom: 10px; padding: 9px 8px 5px 8px; border-radius: 14px;
      background: color-mix(in srgb, var(--ink-900) 72%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
    }
    .scrub {
      --p: 0%;
      -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 14px; margin: 0; padding: 0;
      background: transparent; cursor: pointer;
    }
    .scrub:disabled { cursor: default; }
    .scrub::-webkit-slider-runnable-track {
      height: 4px; border-radius: 4px;
      background: linear-gradient(to right, var(--brand) var(--p), color-mix(in srgb, var(--on-dark-1) 20%, transparent) var(--p));
    }
    .scrub::-moz-range-track { height: 4px; border-radius: 4px; background: color-mix(in srgb, var(--on-dark-1) 20%, transparent); }
    .scrub::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--brand); }
    .scrub::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none; width: 12px; height: 12px; margin-top: -4px; border-radius: 50%; border: 0;
      background: var(--on-dark-1);
    }
    .scrub::-moz-range-thumb { width: 12px; height: 12px; border-radius: 50%; border: 0; background: var(--on-dark-1); }
    .scrub:focus-visible { box-shadow: none; outline: 2px solid var(--brand-400); outline-offset: 2px; border-radius: 4px; }
    .cbtn { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-top: 4px; font-size: 12px; }
    .grp { display: flex; align-items: center; gap: 0; min-width: 0; }
    .cb {
      appearance: none; border: 0; background: transparent; color: var(--on-dark-1); cursor: pointer; flex: none;
      width: 28px; height: 30px; border-radius: 8px; display: grid; place-items: center; padding: 0;
    }
    .cb:hover:not(:disabled) { background: color-mix(in srgb, var(--on-dark-1) 12%, transparent); }
    .cb:disabled { opacity: .45; cursor: default; }
    .cb mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .tm { margin-left: 4px; color: var(--on-dark-3); white-space: nowrap; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
    .spd { display: flex; gap: 3px; flex: none; }
    .spd button {
      appearance: none; border: 0; background: transparent; font: inherit; font-size: 11px; font-weight: 700; color: var(--on-dark-3);
      padding: 0; min-height: 24px; border-radius: 6px; cursor: pointer; display: grid; place-items: center;
    }
    .spd button span { display: block; padding: 2px 5px; border-radius: 6px; line-height: 1.45; }
    .spd button:hover { color: var(--on-dark-1); }
    .spd button.on span { background: var(--on-dark-1); color: var(--ink-800); }
    .err { display: flex; gap: 8px; align-items: flex-start; margin: 8px 0 0; font-size: .85rem; color: var(--text-muted); }
    .err mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--info); flex-shrink: 0; }
    .err a, .retry { color: var(--brand-fg); font-weight: 600; }
    .retry { appearance: none; border: 0; background: none; padding: 0; font: inherit; cursor: pointer; }
    @media (max-width: 640px) {
      .ctrl { padding: 8px 8px 4px; }
      .scrub { height: 44px; margin: -12px 0 -10px; }
      .cb { width: 40px; height: 44px; }
      .spd button { min-height: 44px; min-width: 40px; }
      .spd button span { padding: 3px 7px; }
      .cbtn { margin-top: 0; }
    }
  `,
})
export class ReviewPlayer implements OnInit {
  private readonly videos = inject(VideoService);
  private readonly videoRef = viewChild<ElementRef<HTMLVideoElement>>('video');

  readonly videoId = input.required<number>();
  readonly label = input('');
  readonly duration = input<number | null>(null);
  /** «1 de 3» in the queue. */
  readonly position = input<string | null>(null);

  readonly src = signal<string | null>(null);
  readonly downloadUrl = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly ready = signal(false);
  readonly playing = signal(false);
  readonly started = signal(false);
  readonly time = signal(0);
  readonly rate = signal<1 | 0.5>(1);
  private readonly meta = signal<{ duration: number; vertical: boolean } | null>(null);

  readonly total = computed(() => this.meta()?.duration ?? this.duration() ?? 0);
  readonly progress = computed(() => (this.total() ? Math.min(100, (this.time() / this.total()) * 100) : 0));
  readonly orientation = computed(() => {
    const m = this.meta();
    return m ? (m.vertical ? 'Vertical' : 'Horizontal') : 'Vídeo';
  });

  ngOnInit(): void {
    this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const link = await firstValueFrom(this.videos.link(this.videoId()));
      this.downloadUrl.set(this.absolute(link.downloadUrl));
      this.src.set(this.absolute(link.url));
    } catch {
      this.error.set('No se pudo cargar el vídeo. Revisa tu conexión.');
    } finally {
      this.loading.set(false);
    }
  }

  onMeta(): void {
    const v = this.videoRef()?.nativeElement;
    if (!v) return;
    v.playbackRate = this.rate();
    this.meta.set({ duration: Number.isFinite(v.duration) ? v.duration : this.duration() ?? 0, vertical: v.videoHeight >= v.videoWidth });
    this.ready.set(true);
  }

  onTime(): void {
    const v = this.videoRef()?.nativeElement;
    if (v) this.time.set(v.currentTime);
  }

  onError(): void {
    this.ready.set(false);
    this.error.set('Este navegador no puede reproducir este formato.');
  }

  toggle(): void {
    const v = this.videoRef()?.nativeElement;
    if (!v) return;
    this.started.set(true);
    if (v.paused || v.ended) {
      v.play().catch(() => undefined);
    } else {
      v.pause();
    }
  }

  step(frames: number): void {
    const v = this.videoRef()?.nativeElement;
    if (!v || !this.ready()) return;
    this.started.set(true);
    v.pause();
    v.currentTime = Math.min(Math.max(0, v.currentTime + frames * FRAME), this.total() || v.currentTime);
    this.time.set(v.currentTime);
  }

  seek(event: Event): void {
    const v = this.videoRef()?.nativeElement;
    if (!v) return;
    this.started.set(true);
    v.currentTime = Number((event.target as HTMLInputElement).value);
    this.time.set(v.currentTime);
  }

  setRate(rate: 1 | 0.5): void {
    this.rate.set(rate);
    const v = this.videoRef()?.nativeElement;
    if (v) v.playbackRate = rate;
  }

  /** «,» and «.» step a frame back / forward, unless the trainer is typing. */
  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || (event.key !== ',' && event.key !== '.')) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (document.querySelector('.modal-backdrop')) return;
    event.preventDefault();
    this.step(event.key === ',' ? -1 : 1);
  }

  format(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds || 0));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /** The API returns /api/... paths; respect a different API base if configured. */
  private absolute(path: string): string {
    return path.startsWith('/api') ? API_BASE_URL + path.slice(4) : path;
  }
}
