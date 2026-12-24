import { DOCUMENT } from '@angular/common';
import {
  Component, ElementRef, OnDestroy, OnInit, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild,
  viewChildren,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TechniqueRequest, TechniqueVideosService } from '../../core/services/technique-videos.service';
import { VideoUploadQueueService, percentOf } from '../../core/services/video-upload-queue.service';
import { TechniqueClip, comparePair, exerciseKey, startIndex } from '../utils/technique-clips';
import { dayLabel, duration } from '../../features/client/videos/video-utils';

/** Playback speeds: technique is easier to see slowed down. */
const SPEEDS = [1, 0.5, 0.25] as const;
type Speed = (typeof SPEEDS)[number];

/**
 * Full-screen viewer of every video of one exercise while training: the trainer's demonstration, the videos
 * the trainer sent and the client's own (with the correction). The videos loop, can be slowed down, are
 * swiped through like stories, and «Comparar» plays the trainer's next to the client's at the same time.
 */
@Component({
  selector: 'app-technique-viewer',
  imports: [MatIconModule],
  host: {
    '(document:keydown)': 'onKey($event)',
  },
  template: `
    @let r = request();
    @let list = clips();
    @let c = clip();
    <div class="tv" role="dialog" aria-modal="true" [attr.aria-label]="'Técnica de ' + r.exercise">
      @if (list.length > 1 && !comparing()) {
        <div class="bars" aria-hidden="true">
          @for (x of list; track x.key; let i = $index) {
            <i><b [style.width.%]="i < index() ? 100 : i === index() ? progress() : 0"></b></i>
          }
        </div>
      }

      <header class="head">
        <div class="titles">
          <span class="ov">{{ comparing() ? 'Comparar técnica' : 'Técnica' }}</span>
          <h2>{{ r.exercise }}</h2>
        </div>
        <button #closeBtn type="button" class="round" (click)="close()" aria-label="Volver al entreno"><mat-icon>close</mat-icon></button>
      </header>

      @if (!list.length) {
        <div class="empty">
          <mat-icon aria-hidden="true">videocam</mat-icon>
          <p><strong>Aún no hay vídeos de este ejercicio</strong></p>
          <p>Grábate haciéndolo y tu entrenador te dirá cómo mejorar. Lo verás aquí con su corrección.</p>
        </div>
      } @else if (comparing() && pair(); as p) {
        <!-- ── Comparar: entrenador y tú a la vez ── -->
        <div class="cmp" (click)="togglePlay()">
          @for (side of [p.ref, p.mine]; track side.key; let s = $index) {
            <div class="pane">
              <span class="who" [class.me]="s === 1">{{ s === 0 ? 'Entrenador' : 'Tú · ' + when(side) }}</span>
              @if (srcs()[side.key]; as url) {
                <video #cmpVideo [src]="url" playsinline loop muted preload="auto" (canplay)="onCompareReady($event)"
                  (error)="failed.set(true)"></video>
              } @else {
                <span class="spin" aria-hidden="true"><mat-icon>hourglass_top</mat-icon></span>
              }
            </div>
          }
          @if (paused()) { <span class="big-play" aria-hidden="true"><mat-icon>play_arrow</mat-icon></span> }
        </div>
      } @else if (c) {
        <!-- ── Un vídeo: desliza para el siguiente ── -->
        <div class="stage" (click)="onStageClick()" (touchstart)="onTouchStart($event)" (touchend)="onTouchEnd($event)">
          @for (k of [c.key]; track k) {
          @if (srcs()[k]; as url) {
            <video #main [src]="url" playsinline loop preload="auto" [muted]="muted()" (canplay)="onReady($event)"
              (timeupdate)="onTime($event)" (play)="paused.set(false)" (pause)="paused.set(true)" (error)="failed.set(true)"
              [attr.aria-label]="label(c)"></video>
          } @else if (!failed()) {
            <span class="spin" aria-hidden="true"><mat-icon>hourglass_top</mat-icon></span>
          }
          }
          @if (failed()) {
            <p class="fail"><mat-icon aria-hidden="true">wifi_off</mat-icon>No se pudo cargar el vídeo.
              <button type="button" class="link" (click)="$event.stopPropagation(); reload()">Reintentar</button></p>
          } @else if (paused() && srcs()[c.key]) {
            <span class="big-play" aria-hidden="true"><mat-icon>play_arrow</mat-icon></span>
          }
          @if (list.length > 1) {
            <button type="button" class="nav prev" [disabled]="index() === 0" (click)="$event.stopPropagation(); go(-1)" aria-label="Vídeo anterior"><mat-icon>chevron_left</mat-icon></button>
            <button type="button" class="nav next" [disabled]="index() === list.length - 1" (click)="$event.stopPropagation(); go(1)" aria-label="Vídeo siguiente"><mat-icon>chevron_right</mat-icon></button>
          }
        </div>
      }

      @if (list.length) {
        <div class="tools">
          <div class="speed" role="group" aria-label="Velocidad">
            @for (s of speeds; track s) {
              <button type="button" [class.on]="speed() === s" [attr.aria-pressed]="speed() === s" (click)="setSpeed(s)">
                {{ s === 1 ? 'Normal' : s === 0.5 ? 'Lento' : 'Muy lento' }}
              </button>
            }
          </div>
          @if (!comparing()) {
            <button type="button" class="round sm" (click)="toggleMute()" [attr.aria-label]="muted() ? 'Activar el sonido' : 'Silenciar'">
              <mat-icon>{{ muted() ? 'volume_off' : 'volume_up' }}</mat-icon>
            </button>
          } @else {
            <button type="button" class="round sm" (click)="restartCompare()" aria-label="Empezar los dos vídeos a la vez desde el principio">
              <mat-icon>replay</mat-icon>
            </button>
          }
          @if (pair()) {
            <button type="button" class="cmp-btn" [class.on]="comparing()" [attr.aria-pressed]="comparing()" (click)="toggleCompare()"
              [attr.aria-label]="comparing() ? 'Ver los vídeos de uno en uno' : 'Comparar tu vídeo con el del entrenador a la vez'">
              <mat-icon aria-hidden="true">{{ comparing() ? 'close_fullscreen' : 'compare' }}</mat-icon>
              {{ comparing() ? 'De uno en uno' : 'Comparar' }}
            </button>
          }
        </div>

        @if (!comparing() && c) {
          <div class="info" aria-live="polite">
            <div class="tagline">
              <span class="tag" [class]="c.kind">{{ title(c) }}</span>
              <span class="meta">{{ meta(c) }}</span>
              @if (c.unseen) { <span class="new">Nuevo</span> }
            </div>
            @if (c.feedback) {
              <div class="fb"><mat-icon aria-hidden="true">sports</mat-icon>
                <div><b>Corrección de tu entrenador</b><p>{{ c.feedback }}</p></div></div>
            } @else if (c.pending) {
              <div class="fb wait"><mat-icon aria-hidden="true">schedule</mat-icon>
                <div><b>Pendiente de corregir</b><p>Tu entrenador lo verá y te dirá qué mejorar.</p></div></div>
            }
            @if (c.note) { <p class="note"><mat-icon aria-hidden="true">notes</mat-icon>{{ c.kind === 'MINE' ? 'Tu nota: ' : '' }}{{ c.note }}</p> }
          </div>

          @if (list.length > 1) {
            <div class="chips" role="tablist" aria-label="Vídeos del ejercicio">
              @for (x of list; track x.key; let i = $index) {
                <button type="button" role="tab" class="chip" [class.on]="i === index()" [attr.aria-selected]="i === index()" (click)="select(i)">
                  <mat-icon aria-hidden="true">{{ icon(x) }}</mat-icon>
                  <span>{{ short(x) }}</span>
                  @if (x.unseen) { <i class="dot" aria-label="nuevo"></i> }
                </button>
              }
            </div>
          }
        } @else if (comparing()) {
          <p class="tip"><mat-icon aria-hidden="true">touch_app</mat-icon>Toca los vídeos para pausar los dos. En «Lento» se ve mejor cada fase del movimiento.</p>
        }
      }

      @if (uploading(); as u) {
        <p class="up"><mat-icon aria-hidden="true">cloud_upload</mat-icon>Subiendo tu vídeo · {{ u }} %. Aparecerá aquí al terminar.</p>
      }

      <footer class="foot">
        <button type="button" class="rec" (click)="record()">
          <mat-icon aria-hidden="true">videocam</mat-icon>{{ hasMine() ? 'Grábate otra vez' : 'Grábate y envíalo' }}
        </button>
        <button type="button" class="back" (click)="close()">Volver al entreno</button>
      </footer>
    </div>
  `,
  styles: `
    :host { position: fixed; inset: 0; z-index: 1500; display: block; }
    .tv {
      position: absolute; inset: 0; height: var(--app-vh, 100dvh); display: flex; flex-direction: column; gap: 10px;
      padding: calc(env(safe-area-inset-top, 0px) + 10px) 14px calc(env(safe-area-inset-bottom, 0px) + 12px);
      background: #07080b; color: #fff; overflow-y: auto; overscroll-behavior: contain;
      animation: tvIn .25s var(--ease, ease) both;
    }
    .tv > * { flex: none; }
    .tv > .stage, .tv > .cmp { flex: 1 1 0; }
    @keyframes tvIn { from { opacity: 0; transform: scale(.98); } to { opacity: 1; transform: none; } }
    .bars { display: flex; gap: 4px; }
    .bars i { flex: 1; height: 3px; border-radius: 3px; background: rgba(255,255,255,.22); overflow: hidden; }
    .bars b { display: block; height: 100%; background: #fff; transition: width .25s linear; }
    .head { display: flex; align-items: center; gap: 10px; }
    .titles { flex: 1; min-width: 0; }
    .ov { font-size: .68rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--brand-300, #ffb38a); }
    h2 { margin: 0; font-size: 1.15rem; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .round {
      flex: none; width: 42px; height: 42px; border-radius: 50%; border: none; display: grid; place-items: center; cursor: pointer;
      background: rgba(255,255,255,.12); color: #fff;
    }
    .round.sm { width: 38px; height: 38px; }
    .round:focus-visible, button:focus-visible { outline: 2px solid var(--brand, #ff7a3d); outline-offset: 2px; }

    .stage, .cmp {
      position: relative; flex: 1 1 0; min-height: 200px; border-radius: 18px; overflow: hidden; background: #000;
      display: grid; place-items: center; touch-action: pan-y; cursor: pointer;
    }
    .stage video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
    .cmp { grid-template-columns: 1fr 1fr; grid-template-rows: minmax(0, 1fr); gap: 3px; background: #15171c; }
    .pane { position: relative; width: 100%; height: 100%; min-height: 0; background: #000; display: grid; place-items: center; }
    .pane video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
    .who {
      position: absolute; z-index: 1; left: 8px; top: 8px; padding: 3px 9px; border-radius: 999px; font-size: .72rem; font-weight: 700;
      background: var(--brand, #ff7a3d); color: #fff;
    }
    .who.me { background: var(--violet, #8b5cf6); }
    .spin mat-icon { font-size: 34px; width: 34px; height: 34px; color: rgba(255,255,255,.6); animation: spin 1.2s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .big-play {
      position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 72px; height: 72px; border-radius: 50%;
      display: grid; place-items: center; background: rgba(0,0,0,.55); pointer-events: none;
    }
    .big-play mat-icon { font-size: 44px; width: 44px; height: 44px; }
    .nav {
      position: absolute; top: 50%; transform: translateY(-50%); width: 40px; height: 40px; border-radius: 50%; border: none;
      display: grid; place-items: center; background: rgba(0,0,0,.45); color: #fff; cursor: pointer;
    }
    .nav:disabled { opacity: 0; pointer-events: none; }
    .nav.prev { left: 8px; } .nav.next { right: 8px; }
    .fail { display: flex; align-items: center; gap: 6px; padding: 0 20px; text-align: center; color: rgba(255,255,255,.8); font-size: .9rem; }
    .link { background: none; border: none; color: var(--brand-300, #ffb38a); font: inherit; font-weight: 700; cursor: pointer; text-decoration: underline; }

    .tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .speed { display: inline-flex; padding: 3px; border-radius: 999px; background: rgba(255,255,255,.1); }
    .speed button {
      border: none; background: none; color: rgba(255,255,255,.75); font: inherit; font-size: .78rem; font-weight: 700;
      padding: 7px 11px; border-radius: 999px; cursor: pointer;
    }
    .speed button.on { background: #fff; color: #111; }
    .cmp-btn {
      margin-left: auto; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 13px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,.25); background: none; color: #fff; font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer;
    }
    .cmp-btn.on, .cmp-btn:hover { background: rgba(255,255,255,.14); }
    .cmp-btn mat-icon { font-size: 19px; width: 19px; height: 19px; }

    .info { display: grid; gap: 8px; }
    .tagline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: .82rem; }
    .tag { padding: 3px 10px; border-radius: 999px; font-weight: 700; font-size: .74rem; background: var(--brand, #ff7a3d); color: #fff; }
    .tag.TRAINER { background: #0ea5e9; }
    .tag.MINE { background: var(--violet, #8b5cf6); }
    .meta { color: rgba(255,255,255,.65); }
    .new { padding: 2px 8px; border-radius: 999px; background: #22c55e; color: #04210f; font-weight: 800; font-size: .7rem; }
    .fb { display: flex; gap: 10px; padding: 11px 13px; border-radius: 14px; background: rgba(34,197,94,.14); border: 1px solid rgba(34,197,94,.35); }
    .fb.wait { background: rgba(255,255,255,.07); border-color: rgba(255,255,255,.14); }
    .fb mat-icon { flex: none; color: #4ade80; }
    .fb.wait mat-icon { color: rgba(255,255,255,.6); }
    .fb b { font-size: .8rem; }
    .fb p { margin: 2px 0 0; font-size: .92rem; line-height: 1.4; white-space: pre-line; }
    .note, .tip, .up { margin: 0; display: flex; gap: 6px; align-items: flex-start; font-size: .84rem; color: rgba(255,255,255,.72); }
    .note mat-icon, .tip mat-icon, .up mat-icon { flex: none; font-size: 18px; width: 18px; height: 18px; }
    .up mat-icon { color: var(--brand-300, #ffb38a); }

    .chips { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
    .chips::-webkit-scrollbar { display: none; }
    .chip {
      position: relative; flex: none; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 12px 0 9px;
      border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff;
      font: inherit; font-size: .8rem; font-weight: 600; cursor: pointer; white-space: nowrap;
    }
    .chip.on { background: #fff; color: #111; border-color: #fff; }
    .chip mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .dot { position: absolute; top: -3px; right: -3px; width: 10px; height: 10px; border-radius: 50%; background: #22c55e; border: 2px solid #07080b; }

    .empty { flex: 1; display: grid; place-content: center; justify-items: center; text-align: center; gap: 4px; padding: 20px; color: rgba(255,255,255,.75); }
    .empty mat-icon { font-size: 48px; width: 48px; height: 48px; color: var(--violet, #8b5cf6); }
    .empty p { margin: 0; max-width: 320px; }

    .foot { display: flex; gap: 10px; margin-top: auto; }
    .foot button {
      flex: 1; min-height: 48px; border-radius: 14px; border: none; font: inherit; font-size: .92rem; font-weight: 700; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    }
    .rec { background: var(--violet, #8b5cf6); color: #fff; }
    .back { background: var(--brand-gradient, var(--brand, #ff7a3d)); color: #fff; }
    @media (min-width: 861px) {
      .tv { left: 50%; width: min(760px, 100%); transform: translateX(-50%); animation: none; }
      :host { background: rgba(0,0,0,.7); }
    }
  `,
})
export class TechniqueViewer implements OnInit, OnDestroy {
  private readonly service = inject(TechniqueVideosService);
  private readonly queue = inject(VideoUploadQueueService);
  private readonly document = inject(DOCUMENT);

  readonly request = input.required<TechniqueRequest>();

  readonly speeds = SPEEDS;
  readonly clips = computed(() => this.service.clips(this.request().exercise, this.request().demo));
  /** Key of the clip on screen (stays on it when the list changes, e.g. a video that has just uploaded). */
  private readonly currentKey = signal<string | null>(null);
  readonly index = computed(() => {
    const list = this.clips();
    const i = list.findIndex((c) => c.key === this.currentKey());
    return i < 0 ? 0 : i;
  });
  readonly clip = computed<TechniqueClip | null>(() => this.clips()[this.index()] ?? null);
  readonly hasMine = computed(() => this.clips().some((c) => c.kind === 'MINE'));
  readonly pair = computed(() => comparePair(this.clips(), this.clip()));

  /** Streaming URLs by clip key, as they arrive. */
  readonly srcs = signal<Record<string, string>>({});
  readonly failed = signal(false);
  readonly paused = signal(false);
  readonly muted = signal(false);
  readonly speed = signal<Speed>(1);
  readonly progress = signal(0);
  readonly comparing = signal(false);

  readonly uploading = computed(() => {
    const key = exerciseKey(this.request().exercise);
    const mine = this.queue.uploads().filter((u) => !u.error && exerciseKey(u.upload.exerciseName) === key);
    return mine.length ? percentOf(mine[0]) || 0 : null;
  });

  private readonly closeBtn = viewChild<ElementRef<HTMLButtonElement>>('closeBtn');
  private readonly main = viewChild<ElementRef<HTMLVideoElement>>('main');
  private readonly cmpVideos = viewChildren<ElementRef<HTMLVideoElement>>('cmpVideo');
  private returnFocus: HTMLElement | null = null;
  private overflow = '';
  private touchStart: { x: number; y: number } | null = null;
  private swallowClick = false;

  constructor() {
    // The videos on screen are requested (and the next one prepared, so swiping is instant).
    effect(() => {
      const list = this.clips();
      const i = this.index();
      const wanted = this.comparing() && this.pair() ? [this.pair()!.ref, this.pair()!.mine] : [list[i], list[i + 1]];
      untracked(() => wanted.filter((c): c is TechniqueClip => !!c).forEach((c) => void this.load(c)));
    });
    afterNextRender(() => this.closeBtn()?.nativeElement.focus());
  }

  ngOnInit(): void {
    this.currentKey.set(this.clips()[startIndex(this.clips())]?.key ?? null);
    this.returnFocus = this.document.activeElement as HTMLElement | null;
    this.overflow = this.document.body.style.overflow;
    this.document.body.style.overflow = 'hidden';
  }

  ngOnDestroy(): void {
    this.document.body.style.overflow = this.overflow;
    this.returnFocus?.focus?.();
  }

  private async load(c: TechniqueClip): Promise<void> {
    if (this.srcs()[c.key]) return;
    try {
      const url = await this.service.link(c);
      this.srcs.update((m) => ({ ...m, [c.key]: url }));
    } catch {
      if (c.key === this.clip()?.key || this.comparing()) this.failed.set(true);
    }
  }

  reload(): void {
    this.failed.set(false);
    const c = this.clip();
    if (!c) return;
    this.srcs.update((m) => {
      const { [c.key]: _, ...rest } = m;
      return rest;
    });
    void this.load(c);
  }

  // ── Single video ────────────────────────────────────────────────────────

  onReady(event: Event): void {
    const v = event.target as HTMLVideoElement;
    v.playbackRate = this.speed();
    if (v.dataset['started']) return;
    v.dataset['started'] = '1';
    // Sound when the browser allows it; otherwise muted (a video that doesn't start looks broken).
    v.play().catch(() => {
      this.muted.set(true);
      v.muted = true;
      v.play().catch(() => this.paused.set(true));
    });
  }

  onTime(event: Event): void {
    const v = event.target as HTMLVideoElement;
    this.progress.set(v.duration ? (v.currentTime / v.duration) * 100 : 0);
  }

  onStageClick(): void {
    if (this.swallowClick) {
      this.swallowClick = false;
      return;
    }
    this.togglePlay();
  }

  togglePlay(): void {
    const videos = this.comparing() ? this.cmpVideos().map((r) => r.nativeElement) : [this.main()?.nativeElement].filter((v): v is HTMLVideoElement => !!v);
    if (!videos.length) return;
    const play = videos.some((v) => v.paused);
    for (const v of videos) {
      if (play) void v.play().catch(() => undefined);
      else v.pause();
    }
    if (this.comparing()) this.paused.set(!play);
  }

  toggleMute(): void {
    this.muted.update((m) => !m);
    const v = this.main()?.nativeElement;
    if (v) v.muted = this.muted();
  }

  setSpeed(s: Speed): void {
    this.speed.set(s);
    const all = [this.main()?.nativeElement, ...this.cmpVideos().map((r) => r.nativeElement)];
    for (const v of all) if (v) v.playbackRate = s;
  }

  select(i: number): void {
    const c = this.clips()[i];
    if (!c || c.key === this.clip()?.key) return;
    this.currentKey.set(c.key);
    this.failed.set(false);
    this.paused.set(false);
    this.progress.set(0);
  }

  go(step: number): void {
    this.select(this.index() + step);
  }

  onTouchStart(e: TouchEvent): void {
    const t = e.touches[0];
    this.touchStart = t ? { x: t.clientX, y: t.clientY } : null;
  }

  onTouchEnd(e: TouchEvent): void {
    const s = this.touchStart;
    const t = e.changedTouches[0];
    this.touchStart = null;
    if (!s || !t) return;
    const dx = t.clientX - s.x;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - s.y) * 1.5) {
      this.swallowClick = true;
      setTimeout(() => (this.swallowClick = false), 400);
      this.go(dx < 0 ? 1 : -1);
    }
  }

  // ── Compare ─────────────────────────────────────────────────────────────

  toggleCompare(): void {
    this.comparing.update((c) => !c);
    this.failed.set(false);
    this.paused.set(false);
  }

  /** Both start together once both can play (and at the same speed). */
  onCompareReady(event: Event): void {
    (event.target as HTMLVideoElement).playbackRate = this.speed();
    const videos = this.cmpVideos().map((r) => r.nativeElement);
    if (videos.length < 2 || videos.some((v) => v.readyState < 3) || videos.some((v) => v.dataset['started'])) return;
    this.restartCompare();
  }

  restartCompare(): void {
    const videos = this.cmpVideos().map((r) => r.nativeElement);
    for (const v of videos) {
      v.dataset['started'] = '1';
      v.currentTime = 0;
      v.playbackRate = this.speed();
      void v.play().catch(() => this.paused.set(true));
    }
    this.paused.set(false);
  }

  // ── Leaving ─────────────────────────────────────────────────────────────

  close(): void {
    this.service.close();
  }

  record(): void {
    this.service.record();
  }

  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') this.close();
    else if (e.key === 'ArrowRight' && !this.comparing()) this.go(1);
    else if (e.key === 'ArrowLeft' && !this.comparing()) this.go(-1);
    else if (e.key === ' ' && (e.target as HTMLElement)?.tagName !== 'BUTTON') {
      e.preventDefault();
      this.togglePlay();
    }
  }

  // ── Texts ───────────────────────────────────────────────────────────────

  title(c: TechniqueClip): string {
    return c.kind === 'DEMO' ? 'Demostración' : c.kind === 'TRAINER' ? 'Vídeo de tu entrenador' : 'Tu vídeo';
  }

  short(c: TechniqueClip): string {
    return c.kind === 'DEMO' ? 'Demostración' : c.kind === 'TRAINER' ? 'Entrenador' : `Tú · ${this.when(c)}`;
  }

  icon(c: TechniqueClip): string {
    if (c.kind === 'DEMO') return 'play_circle';
    if (c.kind === 'TRAINER') return 'sports';
    return c.feedback ? 'task_alt' : 'person';
  }

  when(c: TechniqueClip): string {
    return c.createdAt ? dayLabel(c.createdAt) : '';
  }

  meta(c: TechniqueClip): string {
    const d = duration(c.durationSeconds);
    const first = c.kind === 'DEMO' ? 'Así se hace' : c.kind === 'TRAINER' ? `Te lo envió ${this.when(c)}` : `Enviado ${this.when(c)}`;
    return d ? `${first} · ${d}` : first;
  }

  label(c: TechniqueClip): string {
    return `${this.title(c)}: ${this.request().exercise}`;
  }
}
