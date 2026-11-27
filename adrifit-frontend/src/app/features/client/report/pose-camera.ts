import { AfterViewInit, Component, ElementRef, OnDestroy, effect, input, model, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { SecureImg } from '../../../shared/components/secure-img';
import { REPORT_PHOTO_SIDE } from '../../../shared/utils/image-compress';
import { PoseFigure } from './pose-figure';
import { PhotoSlot } from './report-utils';

type CameraState = 'starting' | 'live' | 'review' | 'error';
type Facing = 'environment' | 'user';
type Timer = 0 | 3 | 10;

const FACING_KEY = 'adrifit_report_camera';
const TIMER_KEY = 'adrifit_report_timer';

function readPref(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice only lasts while the page is open.
  }
}

/** The browser can show the camera inside the page (an <input capture> can't draw anything over it). */
export function liveCameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false;
}

let nextId = 0;

/**
 * Camera inside the app for the photos of the check-in: the outline of the pose (or the photo of the
 * same pose from the last check-in, see-through) over the live image, a self-timer, front / back
 * camera and "Galería". Each photo is shown before it is used. When the camera can't be opened it says
 * why and offers the phone's own camera or the gallery instead (`unavailable` tells the page, which
 * then goes straight to the file picker next time).
 */
@Component({
  selector: 'app-pose-camera',
  imports: [MatIconModule, SecureImg, PoseFigure],
  template: `
    <div #dialog class="cam" role="dialog" aria-modal="true" [attr.aria-labelledby]="id + '-t'" (keydown)="onKey($event)">
      <div class="cam-top">
        <button type="button" class="cam-btn" (click)="close()" aria-label="Cerrar la cámara"><mat-icon>close</mat-icon></button>
        <div class="cam-title" [id]="id + '-t'">
          <strong>{{ label() }}</strong>
          @if (hint()) { <span>{{ hint() }}</span> }
        </div>
        <div class="cam-tools">
          @if (state() === 'live') {
            <button type="button" class="cam-btn" (click)="cycleTimer()" [attr.aria-label]="timerLabel()" [title]="timerLabel()">
              <mat-icon>{{ timer() === 0 ? 'timer_off' : timer() === 3 ? 'timer_3' : 'timer_10' }}</mat-icon>
            </button>
            @if (canFlip()) {
              <button type="button" class="cam-btn" (click)="flip()" aria-label="Cambiar de cámara" title="Cambiar de cámara">
                <mat-icon>flip_camera_ios</mat-icon>
              </button>
            }
          }
        </div>
      </div>

      <div class="cam-stage">
        <div class="cam-frame">
          @if (state() !== 'error') {
            <video #video class="cam-video" [class.mirror]="facing() === 'user'" [hidden]="state() === 'review'"
              playsinline muted autoplay aria-hidden="true"></video>
          }
          @switch (state()) {
            @case ('starting') {
              <div class="cam-msg" role="status"><span class="cam-spin" aria-hidden="true"></span>Abriendo la cámara…</div>
            }
            @case ('live') {
              @if (ghost() && ghostSrc()) {
                <div class="cam-ghost" [class.mirror]="facing() === 'user'" aria-hidden="true">
                  <app-secure-img [src]="ghostSrc()!" alt="" imgClass="cam-ghost-img" />
                </div>
                @if (ghostLabel()) { <span class="cam-tag">{{ ghostLabel() }}</span> }
              } @else {
                <app-pose-figure class="cam-fig" [slot]="slot()" />
              }
              @if (countdown()) { <span class="cam-count" aria-live="assertive">{{ countdown() }}</span> }
            }
            @case ('review') {
              @if (shot(); as s) { <img class="cam-shot" [src]="s.url" [alt]="'Foto de ' + label()" /> }
            }
            @case ('error') {
              <div class="cam-msg err" role="alert">
                <mat-icon aria-hidden="true">no_photography</mat-icon>
                <p>{{ errorText() }}</p>
                <button #fallbackBtn type="button" class="cam-pill go" (click)="file.click()">
                  <mat-icon aria-hidden="true">add_a_photo</mat-icon>Hacer o elegir la foto
                </button>
              </div>
            }
          }
        </div>
      </div>

      <div class="cam-bottom">
        @if (state() === 'review') {
          <button type="button" class="cam-pill" (click)="retake()"><mat-icon aria-hidden="true">replay</mat-icon>Repetir</button>
          <button #useBtn type="button" class="cam-pill go" [disabled]="busy()" (click)="use()"><mat-icon aria-hidden="true">check</mat-icon>Usar foto</button>
        } @else if (state() !== 'error') {
          <button type="button" class="cam-side" [disabled]="busy()" (click)="file.click()">
            <mat-icon aria-hidden="true">photo_library</mat-icon><span>Galería</span>
          </button>
          <button #shutterBtn type="button" class="cam-shutter" [class.counting]="countdown() > 0" [disabled]="state() !== 'live' || busy()"
            (click)="shutter()" [attr.aria-label]="countdown() ? 'Cancelar el temporizador' : 'Hacer la foto de ' + label()">
            @if (countdown()) { <mat-icon aria-hidden="true">close</mat-icon> }
          </button>
          <button type="button" class="cam-side" role="switch" [attr.aria-checked]="ghost() && !!ghostSrc()" [disabled]="!ghostSrc()"
            (click)="ghost.set(!ghost())" [title]="ghostSrc() ? 'Foto anterior de guía' : 'Aún no hay foto anterior de esta pose'">
            <mat-icon aria-hidden="true">{{ ghost() && ghostSrc() ? 'layers' : 'layers_clear' }}</mat-icon><span>Foto anterior</span>
          </button>
        }
      </div>

      <input #file type="file" accept="image/*" class="cam-file" tabindex="-1" aria-hidden="true" (change)="onFile($event)" />
    </div>
  `,
  styles: `
    :host {
      position: fixed; left: 0; right: 0; top: 0; z-index: 1250; display: block;
      height: var(--app-height, 100dvh);
    }
    .cam {
      position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden;
      background: var(--ink-950); color: var(--on-dark-1); overscroll-behavior: contain;
      padding: env(safe-area-inset-top, 0px) 0 env(safe-area-inset-bottom, 0px);
      animation: camIn 0.22s var(--ease);
    }
    @keyframes camIn { from { opacity: 0; } to { opacity: 1; } }

    .cam-top { display: flex; align-items: center; gap: 10px; padding: 8px 12px; min-height: 60px; }
    .cam-title { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
    .cam-title strong { font-family: 'Sora', sans-serif; font-size: 1.05rem; letter-spacing: -0.02em; }
    .cam-title span { font-size: 0.78rem; color: var(--on-dark-3); }
    .cam-tools { display: flex; gap: 6px; }
    .cam-btn {
      width: 44px; height: 44px; border-radius: 14px; border: 0; display: grid; place-items: center; cursor: pointer;
      background: color-mix(in srgb, var(--on-dark-1) 10%, transparent); color: var(--on-dark-1);
      mat-icon { font-size: 22px; width: 22px; height: 22px; }
    }
    .cam-btn:hover { background: color-mix(in srgb, var(--on-dark-1) 18%, transparent); }

    .cam-stage { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 0 12px; touch-action: none; }
    .cam-frame {
      position: relative; height: 100%; max-height: 100%; aspect-ratio: 3 / 4; max-width: 100%;
      border-radius: 22px; overflow: hidden; background: var(--ink-900);
      display: grid; place-items: center;
    }
    @supports not (aspect-ratio: 3 / 4) { .cam-frame { width: 100%; } }
    .cam-video, .cam-shot { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .cam-shot { object-fit: contain; background: var(--ink-950); }
    .mirror { transform: scaleX(-1); }
    .cam-ghost { position: absolute; inset: 0; opacity: 0.38; pointer-events: none; }
    .cam-ghost app-secure-img { width: 100%; height: 100%; }
    :host ::ng-deep .cam-ghost-img { width: 100%; height: 100%; min-height: 0 !important; object-fit: cover; background: transparent; }
    .cam-tag {
      position: absolute; top: 10px; left: 10px; padding: 4px 10px; border-radius: 999px; font-size: 0.74rem; font-weight: 600;
      background: color-mix(in srgb, var(--ink-950) 60%, transparent); color: var(--on-dark-1);
    }
    .cam-fig {
      position: absolute; left: 50%; bottom: 3%; height: 86%; width: auto; aspect-ratio: 60 / 100; transform: translateX(-50%);
      pointer-events: none; fill: none; stroke: var(--brand-400); stroke-width: 0.55; stroke-dasharray: 2 1.6;
      filter: drop-shadow(0 0 2px color-mix(in srgb, var(--ink-950) 70%, transparent));
    }
    .cam-count {
      position: absolute; inset: 0; display: grid; place-items: center; font-family: 'Sora', sans-serif; font-weight: 700;
      font-size: 6rem; color: var(--on-dark-1); text-shadow: 0 4px 24px color-mix(in srgb, var(--ink-950) 70%, transparent);
    }
    .cam-msg {
      position: relative; display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 24px; text-align: center;
      color: var(--on-dark-2); font-size: 0.92rem; line-height: 1.5;
      mat-icon { font-size: 40px; width: 40px; height: 40px; color: var(--on-dark-4); }
      p { margin: 0; max-width: 300px; }
    }
    .cam-spin {
      width: 28px; height: 28px; border-radius: 50%; border: 3px solid color-mix(in srgb, var(--on-dark-1) 25%, transparent);
      border-top-color: var(--brand-400); animation: camSpin 0.8s linear infinite;
    }
    @keyframes camSpin { to { transform: rotate(360deg); } }

    .cam-bottom {
      display: flex; align-items: center; justify-content: space-around; gap: 12px; padding: 16px 16px 20px; min-height: 112px;
    }
    .cam-side {
      width: 92px; min-height: 56px; white-space: nowrap; border: 0; border-radius: 16px; background: transparent; color: var(--on-dark-1); cursor: pointer;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font: inherit; font-size: 0.72rem; font-weight: 600;
      mat-icon { width: 44px; height: 44px; line-height: 44px; font-size: 22px; border-radius: 14px; text-align: center;
        background: color-mix(in srgb, var(--on-dark-1) 10%, transparent); }
    }
    .cam-side[aria-checked='true'] mat-icon { background: var(--brand); }
    .cam-side:disabled { opacity: 0.45; cursor: default; }
    .cam-shutter {
      width: 76px; height: 76px; border-radius: 50%; cursor: pointer; display: grid; place-items: center; flex: none;
      border: 4px solid var(--on-dark-1); background: var(--brand-gradient); color: var(--on-dark-1);
      box-shadow: 0 0 0 4px var(--ink-950) inset, var(--brand-glow); transition: transform 0.15s var(--ease);
      mat-icon { font-size: 30px; width: 30px; height: 30px; }
    }
    .cam-shutter:active { transform: scale(0.94); }
    .cam-shutter.counting { background: color-mix(in srgb, var(--on-dark-1) 16%, transparent); }
    .cam-shutter:disabled { opacity: 0.5; cursor: default; }
    .cam-pill {
      flex: 1; max-width: 220px; min-height: 52px; border-radius: 18px; border: 0; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; font: inherit; font-weight: 700; font-size: 0.98rem;
      background: color-mix(in srgb, var(--on-dark-1) 12%, transparent); color: var(--on-dark-1);
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
    }
    .cam-pill.go { background: var(--brand-gradient); box-shadow: var(--brand-glow); color: #fff; }
    .cam-msg .cam-pill { flex: none; max-width: none; padding: 0 22px; white-space: nowrap; }
    .cam-file { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
    :focus-visible { box-shadow: 0 0 0 3px var(--brand-400); outline: none; }
  `,
})
export class PoseCamera implements AfterViewInit, OnDestroy {
  /** The photo being taken (its outline). */
  readonly slot = input.required<PhotoSlot>();
  readonly label = input.required<string>();
  /** "Foto 2 de 4", "Foto extra". */
  readonly hint = input('');
  /** API path of the photo of this pose in the last check-in. */
  readonly ghostSrc = input<string | null>(null);
  /** "Perfil del 1 oct". */
  readonly ghostLabel = input('');
  /** Show the last photo of the pose over the camera (the page keeps the preference). */
  readonly ghost = model(true);
  /** The page is still preparing the last photo: no new one until it is placed. */
  readonly busy = input(false);

  readonly captured = output<File>();
  readonly closed = output<void>();
  /** The camera can't be shown here (not supported, no camera or no permission). */
  readonly unavailable = output<void>();

  readonly id = `pcam-${++nextId}`;
  readonly state = signal<CameraState>('starting');
  readonly errorText = signal('');
  readonly facing = signal<Facing>(readPref(FACING_KEY) === 'user' ? 'user' : 'environment');
  readonly timer = signal<Timer>(([0, 3, 10] as Timer[]).find((t) => String(t) === readPref(TIMER_KEY)) ?? 0);
  readonly countdown = signal(0);
  readonly shot = signal<{ file: File; url: string } | null>(null);
  readonly canFlip = signal(false);

  private readonly stream = signal<MediaStream | null>(null);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');
  private readonly shutterBtn = viewChild<ElementRef<HTMLButtonElement>>('shutterBtn');
  private readonly useBtn = viewChild<ElementRef<HTMLButtonElement>>('useBtn');
  private readonly fallbackBtn = viewChild<ElementRef<HTMLButtonElement>>('fallbackBtn');
  private tick: ReturnType<typeof setInterval> | null = null;
  /** Each start() gets a number: the answer of an older one (after a quick flip) is dropped. */
  private attempt = 0;
  private destroyed = false;
  private readonly onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      this.cancelCountdown();
      this.stopStream();
    } else if (this.state() !== 'error' && !this.stream()) {
      void this.start();
    }
  };

  constructor() {
    effect(() => {
      const v = this.video()?.nativeElement;
      const s = this.stream();
      if (v && s && v.srcObject !== s) {
        v.srcObject = s;
        void v.play().catch(() => undefined);
      }
    });
  }

  timerLabel(): string {
    return this.timer() ? `Temporizador: ${this.timer()} segundos` : 'Temporizador: no';
  }

  ngAfterViewInit(): void {
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.start();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.cancelCountdown();
    this.stopStream();
    const s = this.shot();
    if (s) URL.revokeObjectURL(s.url);
  }

  private async start(): Promise<void> {
    const attempt = ++this.attempt;
    this.stopStream();
    if (this.state() !== 'review') this.state.set('starting');
    if (!liveCameraSupported()) {
      this.fail('Este navegador no deja usar la cámara dentro de la app. Hazla con la cámara del móvil o elígela de la galería.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: this.facing() }, width: { ideal: 1200 }, height: { ideal: 1600 } },
      });
      if (this.destroyed || attempt !== this.attempt) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream.set(stream);
      if (this.state() !== 'review') {
        this.state.set('live');
        setTimeout(() => this.shutterBtn()?.nativeElement.focus());
      }
      navigator.mediaDevices.enumerateDevices?.()
        .then((list) => this.canFlip.set(list.filter((d) => d.kind === 'videoinput').length > 1))
        .catch(() => undefined);
    } catch (e) {
      if (this.destroyed || attempt !== this.attempt) return;
      const name = (e as { name?: string } | null)?.name;
      this.fail(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'No has dado permiso para usar la cámara. Puedes hacer la foto con la cámara del móvil o elegirla de la galería.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No hay ninguna cámara disponible en este dispositivo. Elige la foto de la galería.'
            : 'No se ha podido abrir la cámara (puede que la esté usando otra app). Hazla con la cámara del móvil o elígela de la galería.',
      );
    }
  }

  private fail(text: string): void {
    this.errorText.set(text);
    this.state.set('error');
    this.unavailable.emit();
    setTimeout(() => this.fallbackBtn()?.nativeElement.focus());
  }

  private stopStream(): void {
    this.stream()?.getTracks().forEach((t) => t.stop());
    this.stream.set(null);
  }

  flip(): void {
    this.facing.set(this.facing() === 'user' ? 'environment' : 'user');
    writePref(FACING_KEY, this.facing());
    void this.start();
  }

  cycleTimer(): void {
    const next: Timer = this.timer() === 0 ? 3 : this.timer() === 3 ? 10 : 0;
    this.timer.set(next);
    writePref(TIMER_KEY, String(next));
  }

  shutter(): void {
    if (this.state() !== 'live' || this.busy()) return;
    if (this.countdown()) {
      this.cancelCountdown();
      return;
    }
    if (!this.timer()) {
      void this.capture();
      return;
    }
    this.countdown.set(this.timer());
    this.tick = setInterval(() => {
      const left = this.countdown() - 1;
      if (left > 0) {
        this.countdown.set(left);
      } else {
        this.cancelCountdown();
        void this.capture();
      }
    }, 1000);
  }

  private cancelCountdown(): void {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    this.countdown.set(0);
  }

  /** The frame as it is seen (3:4, centre of the image), at most REPORT_PHOTO_SIDE px, as JPEG. */
  private async capture(): Promise<void> {
    const v = this.video()?.nativeElement;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    const ratio = 3 / 4;
    let sw = vw;
    let sh = vh;
    if (vw / vh > ratio) sw = Math.round(vh * ratio);
    else sh = Math.round(vw / ratio);
    const scale = Math.min(1, REPORT_PHOTO_SIDE / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    canvas.width = canvas.height = 0;
    if (!blob || this.destroyed) return;
    const now = Date.now();
    const file = new File([blob], `seguimiento-${this.slot().toLowerCase()}-${now}.jpg`, { type: 'image/jpeg', lastModified: now });
    this.shot.set({ file, url: URL.createObjectURL(file) });
    this.state.set('review');
    setTimeout(() => this.useBtn()?.nativeElement.focus());
  }

  retake(): void {
    const s = this.shot();
    if (s) URL.revokeObjectURL(s.url);
    this.shot.set(null);
    this.state.set(this.stream() ? 'live' : 'starting');
    if (!this.stream()) void this.start();
    else setTimeout(() => this.shutterBtn()?.nativeElement.focus());
  }

  use(): void {
    const s = this.shot();
    if (!s) return;
    this.shot.set(null);
    URL.revokeObjectURL(s.url);
    this.state.set(this.stream() ? 'live' : 'starting');
    // The page may move on to the next pose (same camera, new outline) or close it.
    this.captured.emit(s.file);
    setTimeout(() => this.shutterBtn()?.nativeElement.focus());
  }

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.captured.emit(file);
  }

  close(): void {
    this.cancelCountdown();
    this.stopStream();
    this.closed.emit();
  }

  /** Esc closes; Tab stays inside the camera. */
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = Array.from(
      this.dialog().nativeElement.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])'),
    ).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
