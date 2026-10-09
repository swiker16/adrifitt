import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnInit, booleanAttribute, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { InstallPlatform, InstallService } from '../../core/services/install.service';

let nextId = 0;

/**
 * Step-by-step "install the app" guide for iPhone, Android and computer (auto-selects the
 * current device). Each step has a small drawing of the button or screen to tap. On a computer
 * it shows a QR code to open the app link on the phone.
 * - `framed`: the device picker and the steps go inside a card (download page).
 * - `pointer`: on an iPhone, a bubble points at Safari's Compartir button (hides on scroll or after 6 s).
 */
@Component({
  selector: 'app-install-guide',
  imports: [MatIconModule],
  template: `
    @if (install.inAppBrowser) {
      <div class="alert warn in-app">
        <mat-icon aria-hidden="true">open_in_browser</mat-icon>
        <span>Estás dentro de otra app (Instagram, Facebook…). Toca <strong>⋯</strong> y elige
          <strong>«Abrir en el navegador»</strong> para poder instalar AdriFitt.</span>
      </div>
    }

    <div class="panel" [class.framed]="framed()">
      <div class="dev" role="tablist" aria-label="Tu dispositivo" (keydown)="onTabKey($event)">
        @for (t of tabs; track t.id) {
          <button type="button" role="tab" [id]="uid + '-tab-' + t.id" [attr.aria-controls]="uid + '-panel'"
                  [attr.aria-selected]="tab() === t.id" [attr.tabindex]="tab() === t.id ? 0 : -1"
                  [class.on]="tab() === t.id" (click)="tab.set(t.id)">
            <mat-icon aria-hidden="true">{{ t.icon }}</mat-icon><span>{{ t.label }}</span>
          </button>
        }
      </div>

      <p class="detect" [class.other]="tab() !== install.platform">
        <mat-icon aria-hidden="true">{{ tab() === install.platform ? 'check_circle' : 'devices' }}</mat-icon>
        <span>Detectado: {{ install.detectedLabel }}</span>
      </p>

      <div class="body" role="tabpanel" [id]="uid + '-panel'" [attr.aria-labelledby]="uid + '-tab-' + tab()">
        @switch (tab()) {
          @case ('ios') {
            <ol class="steps" aria-label="Pasos para instalarla en iPhone">
              <li class="st">
                <span class="n" aria-hidden="true">1</span>
                @if (iosShare() === 'top') {
                  <div class="t">Toca <strong>Compartir</strong> junto a la barra de direcciones, arriba.</div>
                  <span class="vis addr" aria-hidden="true"><i></i><mat-icon>ios_share</mat-icon></span>
                } @else if (iosShare() === 'more') {
                  <div class="t">Toca <strong>⋯</strong> abajo a la derecha y luego <strong>Compartir</strong>.</div>
                  <span class="vis" aria-hidden="true"><mat-icon>more_horiz</mat-icon></span>
                } @else {
                  <div class="t">Toca <strong>Compartir</strong> en la barra de abajo de Safari.</div>
                  <span class="vis" aria-hidden="true"><mat-icon>ios_share</mat-icon></span>
                }
              </li>
              <li class="st">
                <span class="n" aria-hidden="true">2</span>
                <div class="t">Elige <strong>«Añadir a pantalla de inicio»</strong>.</div>
                <span class="vis sheet" aria-hidden="true"><i></i><i class="hl"></i><i></i></span>
              </li>
              <li class="st">
                <span class="n" aria-hidden="true">3</span>
                <div class="t">Pulsa <strong>«Añadir»</strong> y ábrela desde tu inicio.</div>
                <span class="vis home" aria-hidden="true"><b></b><b class="app"></b><b></b><b></b><b></b><b></b></span>
              </li>
            </ol>
          }
          @case ('android') {
            @if (install.platform === 'android' && install.canPrompt()) {
              <div class="cta">
                <button type="button" class="btn btn-primary btn-lg btn-block" (click)="nativeInstall()">
                  <mat-icon aria-hidden="true">install_mobile</mat-icon> Instalar AdriFitt
                </button>
                <p class="note center">Un toque y la tendrás en tu pantalla de inicio.</p>
              </div>
            } @else {
              <ol class="steps" aria-label="Pasos para instalarla en Android">
                <li class="st">
                  <span class="n" aria-hidden="true">1</span>
                  <div class="t">Abre el menú del navegador <strong>⋮</strong> (arriba a la derecha).</div>
                  <span class="vis addr" aria-hidden="true"><i></i><mat-icon>more_vert</mat-icon></span>
                </li>
                <li class="st">
                  <span class="n" aria-hidden="true">2</span>
                  <div class="t">Elige <strong>«Instalar aplicación»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.</div>
                  <span class="vis sheet" aria-hidden="true"><i></i><i class="hl"></i><i></i></span>
                </li>
                <li class="st">
                  <span class="n" aria-hidden="true">3</span>
                  <div class="t">Confirma con <strong>«Instalar»</strong>. La encontrarás junto a tus apps.</div>
                  <span class="vis home" aria-hidden="true"><b></b><b class="app"></b><b></b><b></b><b></b><b></b></span>
                </li>
              </ol>
            }
          }
          @case ('desktop') {
            <div class="qr-block">
              @if (qr()) {
                <img [src]="qr()" width="160" height="160" alt="Código QR para abrir AdriFitt en el móvil" />
              } @else {
                <div class="qr-placeholder skeleton" aria-hidden="true"></div>
              }
              <div class="qr-text">
                <strong>Escanéalo con la cámara del móvil</strong>
                <p>Se abrirá AdriFitt y podrás instalarla en tu pantalla de inicio.</p>
                <code>{{ link }}</code>
              </div>
            </div>
            @if (install.platform === 'desktop') {
              <div class="desk">
                @if (install.canPrompt()) {
                  <button type="button" class="btn btn-outline btn-block" (click)="nativeInstall()">
                    <mat-icon aria-hidden="true">install_desktop</mat-icon> Instalar también en este ordenador
                  </button>
                } @else {
                  <p class="note"><mat-icon aria-hidden="true">install_desktop</mat-icon>
                    <span>En el ordenador: en Chrome o Edge pulsa el icono de instalar de la barra de direcciones.</span></p>
                }
              </div>
            }
          }
        }
      </div>
    </div>

    @if (tab() === 'ios') {
      <p class="note out"><mat-icon aria-hidden="true">info</mat-icon>
        <span>Necesitas iOS 16.4 o posterior para recibir notificaciones.@if (install.platform !== 'ios' || install.iosBrowser !== 'safari' || install.inAppBrowser) { Si no ves la opción, abre el enlace en Safari.}</span>
      </p>
    }

    @if (bubble(); as place) {
      <div class="bubble" [class.top]="place === 'top'" [class.right]="place === 'more'" aria-hidden="true" (click)="bubbleOn.set(false)">
        <mat-icon>{{ place === 'top' ? 'north' : 'south' }}</mat-icon>
        Empieza aquí: toca {{ place === 'more' ? '⋯' : 'Compartir' }}
      </div>
    }
  `,
  styles: `
    :host { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; min-width: 0; }
    .in-app { align-items: center; }
    .panel { min-width: 0; }
    .panel.framed {
      background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
      box-shadow: var(--shadow-sm); padding: 14px 16px 6px;
    }

    /* Device picker (iPhone · Android · Ordenador) */
    .dev { display: flex; background: var(--ink-100); border-radius: 13px; padding: 3px; }
    .dev button {
      position: relative; flex: 1 1 0; min-width: 0; height: 38px; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 0 4px; border: 0; border-radius: 10px; background: transparent; color: var(--text-muted);
      font: inherit; font-size: 13px; font-weight: 600; white-space: nowrap; cursor: pointer; transition: background .15s, color .15s, box-shadow .15s;
    }
    /* 44 px touch target: the hit area reaches the edges of the grey track. */
    .dev button::after { content: ''; position: absolute; inset: -3px 0; }
    .dev button span { overflow: hidden; text-overflow: ellipsis; }
    .dev button:hover { color: var(--text); }
    .dev button.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); }
    .dev button:focus-visible { outline: 2px solid var(--brand); outline-offset: 1px; }
    .dev mat-icon { font-size: 16px; width: 16px; height: 16px; flex: none; }
    @media (max-width: 339px) { .dev mat-icon { display: none; } }

    .detect { display: flex; align-items: center; gap: 6px; margin: 10px 2px 2px; font-size: 12px; font-weight: 600; line-height: 1.35; color: var(--success-fg); }
    .detect.other { color: var(--text-muted); }
    .detect mat-icon { font-size: 15px; width: 15px; height: 15px; flex: none; }

    /* Steps with a drawing of what to tap */
    .steps { list-style: none; margin: 0; padding: 0; }
    .st { display: flex; gap: 12px; align-items: center; padding: 11px 0; border-top: 1px solid var(--border); }
    .n {
      width: 26px; height: 26px; border-radius: 50%; flex: none; display: grid; place-items: center;
      background: var(--brand-gradient); color: #fff; font-weight: 700; font-size: 12.5px;
    }
    .t { flex: 1; min-width: 0; font-size: 13.5px; line-height: 1.4; }
    .t strong { font-weight: 700; }
    .vis { width: 58px; height: 44px; border-radius: 11px; background: var(--ink-100); display: grid; place-items: center; flex: none; }
    .vis mat-icon { font-size: 22px; width: 22px; height: 22px; color: var(--info); }
    .vis.addr { display: flex; align-items: flex-start; gap: 3px; padding: 6px 4px 0 7px; }
    .vis.addr i { flex: 1; height: 9px; margin-top: 4px; border-radius: 5px; background: var(--ink-150); }
    .vis.addr mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .vis.sheet {
      background: var(--surface); border: 1px solid var(--border);
      display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 3px; padding: 4px 6px;
    }
    .sheet i { display: block; height: 6px; border-radius: 3px; background: var(--ink-150); }
    .sheet i.hl { background: var(--brand-100); box-shadow: inset 0 0 0 1px var(--brand-400); }
    .vis.home {
      background: linear-gradient(145deg, var(--ink-700), var(--ink-800));
      grid-template-columns: repeat(3, 10px); gap: 4px; place-content: center;
    }
    .home b { display: block; width: 10px; height: 10px; border-radius: 3px; background: color-mix(in srgb, var(--on-dark-1) 18%, transparent); }
    .home b.app { border-radius: 50%; background: var(--brand-gradient); }
    :host-context(html[data-theme='dark']) .vis.home {
      background: linear-gradient(145deg, var(--inverse), var(--ink-900)); box-shadow: inset 0 0 0 1px var(--border-strong);
    }

    .cta { display: grid; gap: 10px; padding: 14px 0 10px; }
    .note { display: flex; gap: 8px; align-items: flex-start; margin: 0; font-size: 12.5px; color: var(--text-muted); line-height: 1.45; }
    .note mat-icon { font-size: 17px; width: 17px; height: 17px; flex-shrink: 0; color: var(--text-subtle); }
    .note.center { justify-content: center; text-align: center; }
    .note.out { padding: 0 4px; }

    /* Computer: QR to open the link on the phone */
    .qr-block { display: flex; gap: 18px; align-items: center; padding: 14px 0 12px; border-top: 1px solid var(--border); margin-top: 11px; }
    .qr-block img, .qr-placeholder { width: 160px; height: 160px; border-radius: 14px; flex-shrink: 0; border: 1px solid var(--border); }
    .qr-text { min-width: 0; }
    .qr-text strong { font-size: 14.5px; }
    .qr-text p { margin: 4px 0 8px; color: var(--text-muted); font-size: 13.5px; line-height: 1.45; }
    .qr-text code { font-size: 12.5px; color: var(--brand-fg); word-break: break-all; }
    .desk { padding: 0 0 12px; }
    @media (max-width: 520px) { .qr-block { flex-direction: column; text-align: center; } }

    /* Bubble pointing at Safari's Compartir button (bottom bar), "⋯" (iOS 26) or Chrome's (top). */
    .bubble {
      position: fixed; z-index: 30; left: 50%; bottom: calc(14px + env(safe-area-inset-bottom, 0px)); translate: -50% 0;
      display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-radius: 12px; white-space: nowrap;
      background: var(--inverse); color: var(--on-dark-1); font-size: 12.5px; font-weight: 600; box-shadow: var(--shadow-lg); cursor: pointer;
    }
    .bubble::after {
      content: ''; position: absolute; bottom: -5px; left: 50%; margin-left: -6px; width: 12px; height: 12px;
      background: inherit; transform: rotate(45deg); border-radius: 2px;
    }
    .bubble mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--brand-400); }
    .bubble.right { left: auto; right: 12px; translate: none; }
    .bubble.right::after { left: auto; right: 16px; margin-left: 0; }
    .bubble.top { top: calc(10px + env(safe-area-inset-top, 0px)); bottom: auto; left: auto; right: 12px; translate: none; }
    .bubble.top::after { top: -5px; bottom: auto; left: auto; right: 22px; margin-left: 0; }
    @media (prefers-reduced-motion: no-preference) {
      .bubble { animation: bob 1.6s var(--ease) infinite; }
    }
    @keyframes bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
  `,
})
export class InstallGuide implements OnInit {
  readonly install = inject(InstallService);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  /** Forces a tab (otherwise the current device's). */
  readonly initial = input<InstallPlatform | null>(null);
  /** Device picker and steps inside a card. */
  readonly framed = input(false, { transform: booleanAttribute });
  /** Bubble pointing at the iPhone browser's Compartir button. */
  readonly pointer = input(false, { transform: booleanAttribute });
  readonly installed = output<void>();

  readonly uid = `install-guide-${nextId++}`;
  readonly tabs: { id: InstallPlatform; label: string; icon: string }[] = [
    { id: 'ios', label: 'iPhone', icon: 'phone_iphone' },
    { id: 'android', label: 'Android', icon: 'phone_android' },
    { id: 'desktop', label: 'Ordenador', icon: 'computer' },
  ];
  readonly tab = signal<InstallPlatform>(this.install.platform);
  readonly qr = signal<string | null>(null);
  readonly link = this.install.appLink();

  /**
   * Where Compartir is on this iPhone: the bottom bar (Safari), inside "⋯" (Safari 26's compact bar)
   * or next to the address bar at the top (Chrome, Firefox, Edge…). On other devices, Safari's.
   */
  readonly iosShare = computed<'bottom' | 'more' | 'top'>(() => {
    if (this.install.platform !== 'ios') return 'bottom';
    if (this.install.iosBrowser === 'other') return 'top';
    return (this.install.iosSafariVersion ?? 0) >= 26 ? 'more' : 'bottom';
  });
  readonly bubbleOn = signal(false);
  /** Where the bubble points, or null when it is not shown. */
  readonly bubble = computed(() =>
    this.bubbleOn() && this.tab() === 'ios' ? this.iosShare() : null);

  async ngOnInit(): Promise<void> {
    if (this.initial()) this.tab.set(this.initial()!);
    if (this.pointer() && this.install.platform === 'ios' && !this.install.inAppBrowser) this.showBubble();
    try {
      // Loaded on demand: the QR library is only needed here.
      const QRCode = (await import('qrcode')).default;
      this.qr.set(await QRCode.toDataURL(this.link, { margin: 2, width: 320, color: { dark: '#0C0F14', light: '#FFFFFF' } }));
    } catch {
      this.qr.set(null);
    }
  }

  /** Arrow keys, Home and End move between the device tabs. */
  onTabKey(e: KeyboardEvent): void {
    const ids = this.tabs.map((t) => t.id);
    const i = ids.indexOf(this.tab());
    const moves: Record<string, number> = { ArrowRight: (i + 1) % ids.length, ArrowLeft: (i + ids.length - 1) % ids.length, Home: 0, End: ids.length - 1 };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    this.tab.set(ids[next]);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }

  async nativeInstall(): Promise<void> {
    if ((await this.install.promptInstall()) === 'accepted') this.installed.emit();
  }

  /** The bubble goes away when the page scrolls or after 6 s. */
  private showBubble(): void {
    const win = this.document.defaultView;
    if (!win) return;
    this.bubbleOn.set(true);
    // On phones the body is the scroller (html/body clip sideways), elsewhere the window: watch both.
    const offset = () => win.scrollY + (this.document.body?.scrollTop ?? 0);
    const start = offset();
    const onScroll = () => { if (Math.abs(offset() - start) > 8) hide(); };
    const timer = win.setTimeout(() => hide(), 6000);
    const hide = () => {
      this.bubbleOn.set(false);
      win.clearTimeout(timer);
      win.removeEventListener('scroll', onScroll, { capture: true });
    };
    win.addEventListener('scroll', onScroll, { passive: true, capture: true });
    this.destroyRef.onDestroy(hide);
  }
}
