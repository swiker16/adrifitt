import { Component, OnInit, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { InstallService } from '../../core/services/install.service';
import { NotifyService } from '../../core/services/notify.service';
import { InstallGuide } from '../../shared/components/install-guide';
import { ThemeToggle } from '../../shared/components/theme-toggle';

/**
 * Public download page (/app): the link the trainer shares with clients (WhatsApp, email,
 * Instagram bio). Installs the PWA in one tap where possible, or explains how on iPhone.
 */
@Component({
  selector: 'app-install-page',
  imports: [RouterLink, MatIconModule, InstallGuide, ThemeToggle],
  template: `
    <header class="top">
      <a routerLink="/" class="brand" aria-label="AdriFitt, inicio">
        <img src="brand/logo-96.png" alt="" width="30" height="30" /><span>Adri<em>Fitt</em></span>
      </a>
      <app-theme-toggle variant="icon" />
    </header>

    <main class="wrap">
      <section class="hero" aria-labelledby="download-title">
        <div class="appicon"><img src="brand/logo-192.png" alt="" width="44" height="44" /></div>
        <h1 id="download-title">Descarga <span class="accent">AdriFitt</span></h1>
        <p class="lead">Rutina, dieta, seguimientos y chat con Adri, en tu móvil.</p>
        <ul class="perks" aria-label="Ventajas de la app">
          @for (p of perks; track p.icon) {
            <li [title]="p.detail">
              <mat-icon aria-hidden="true">{{ p.icon }}</mat-icon><span aria-hidden="true">{{ p.label }}</span><span class="sr">{{ p.detail }}</span>
            </li>
          }
        </ul>
      </section>

      <app-install-guide class="guide" framed pointer (installed)="onInstalled()" />

      <p class="login-link">¿Ya la tienes instalada? <a routerLink="/login">Entrar</a></p>
    </main>
  `,
  styles: `
    :host {
      display: block; min-height: var(--app-vh);
      background: radial-gradient(clamp(260px, 42vw, 620px) 200px at 50% 60px, color-mix(in srgb, var(--brand) 20%, transparent), transparent), var(--canvas);
    }
    .top {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      max-width: 980px; margin: 0 auto; padding: calc(8px + env(safe-area-inset-top, 0px)) 20px 10px;
    }
    .brand {
      display: inline-flex; align-items: center; gap: 9px; min-height: 44px;
      font: 800 18px/1 'Sora', sans-serif; letter-spacing: -.03em; color: var(--text); text-decoration: none;
    }
    .brand img { border-radius: 50%; box-shadow: 0 6px 16px -6px color-mix(in srgb, var(--brand) 70%, transparent); }
    .brand em { font-style: normal; color: var(--brand); }
    .accent { color: var(--brand); }
    /* Theme button: 44 px touch target, as in the mockup's top bar. */
    .top ::ng-deep .icon-toggle { width: 44px; height: 44px; border-radius: 14px; box-shadow: var(--shadow-sm); }

    .wrap {
      max-width: 480px; margin: 0 auto; padding: 4px 18px calc(32px + env(safe-area-inset-bottom, 0px));
      display: grid; grid-template-columns: minmax(0, 1fr);
    }
    .hero { text-align: center; margin-top: 4px; }
    .appicon {
      width: 76px; height: 76px; margin: 0 auto; border-radius: 22px; display: grid; place-items: center;
      background: linear-gradient(145deg, var(--ink-700), var(--ink-900));
      box-shadow: 0 18px 40px -14px color-mix(in srgb, var(--brand) 60%, transparent);
    }
    :host-context(html[data-theme='dark']) .appicon {
      background: linear-gradient(145deg, var(--inverse), var(--ink-900));
      box-shadow: inset 0 0 0 1px var(--border-strong), 0 18px 40px -14px color-mix(in srgb, var(--brand) 50%, transparent);
    }
    .appicon img { border-radius: 50%; }
    h1 { margin: 14px 0 0; font: 800 25px/1.12 'Sora', sans-serif; letter-spacing: -.035em; }
    .lead { margin: 6px auto 0; max-width: 360px; font-size: 14px; line-height: 1.5; color: var(--text-muted); }
    .perks { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    .perks li {
      position: relative; display: flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 999px;
      background: var(--surface); border: 1px solid var(--border); font-size: 11.5px; font-weight: 600; line-height: 1.35; color: var(--text-muted);
    }
    .perks mat-icon { font-size: 14px; width: 14px; height: 14px; color: var(--brand); }
    .sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
    @media (max-width: 374px) {
      .wrap { padding-left: 14px; padding-right: 14px; }
      .perks { gap: 6px; }
      .perks li { padding: 4px 7px; }
    }

    .guide { margin-top: 16px; }

    .login-link { margin: 12px 0 0; text-align: center; font-size: 13.5px; color: var(--text-muted); }
    .login-link a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 4px; color: var(--brand-600); font-weight: 600; }

    @media (min-width: 768px) {
      .top { padding-top: calc(16px + env(safe-area-inset-top, 0px)); }
      .wrap { max-width: 520px; padding-top: 16px; }
      .appicon { width: 88px; height: 88px; border-radius: 26px; }
      .appicon img { width: 52px; height: 52px; }
      h1 { font-size: 32px; margin-top: 18px; }
      .lead { max-width: 420px; font-size: 15px; margin-top: 8px; }
      .perks { margin-top: 14px; }
      .perks li { font-size: 12.5px; padding: 5px 11px; }
      .guide { margin-top: 22px; }
    }
  `,
})
export class InstallPage implements OnInit {
  readonly install = inject(InstallService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);

  /** Short pills; the full sentence is read by screen readers and shown on hover. */
  readonly perks = [
    { icon: 'bolt', label: 'Al instante', detail: 'Se abre al instante, a pantalla completa' },
    { icon: 'notifications_active', label: 'Avisos', detail: 'Avisos de mensajes, revisiones y pagos' },
    this.install.platform === 'android'
      ? { icon: 'fingerprint', label: 'Huella', detail: 'Entra con tu huella o tu cara' }
      : { icon: 'fingerprint', label: 'Face ID', detail: 'Entra con Face ID o tu huella' },
    { icon: 'sd_storage', label: '<2 MB', detail: 'Sin tienda de apps y ocupa menos de 2 MB' },
  ];

  ngOnInit(): void {
    // Opened from the installed app: nothing to install, go to the app.
    if (this.install.installed()) this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  onInstalled(): void {
    this.notify.success('¡AdriFitt instalada! Ábrela desde tu pantalla de inicio.');
  }
}
