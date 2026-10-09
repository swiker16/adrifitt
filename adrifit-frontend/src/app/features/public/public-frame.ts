import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeToggle } from '../../shared/components/theme-toggle';

/**
 * Top bar + centred column for the public pages (no login). `wide`: a desktop page (e.g. /datos-alimentos,
 * two columns) instead of the 640 px column; the page lays out its own content. Anything marked
 * `frame-actions` goes in the top bar, before the theme button (e.g. "Entrar").
 */
@Component({
  selector: 'app-public-frame',
  imports: [RouterLink, ThemeToggle],
  host: { '[class.wide]': 'wide()' },
  template: `
    <header class="top">
      <a routerLink="/" class="brand" aria-label="AdriFitt, inicio">
        <img src="brand/logo-96.png" alt="" width="36" height="36" />
        <span>Adri<span class="dot">Fitt</span></span>
      </a>
      <div class="actions">
        <ng-content select="[frame-actions]" />
        <app-theme-toggle variant="icon" />
      </div>
    </header>
    <main class="wrap"><ng-content /></main>
  `,
  styles: `
    :host { display: block; min-height: var(--app-vh); background:
      radial-gradient(900px 460px at 50% -12%, rgba(255, 107, 26, 0.16), transparent 70%), var(--canvas); }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: calc(16px + env(safe-area-inset-top, 0px)) 20px 16px; max-width: 1000px; margin: 0 auto; }
    .brand { display: inline-flex; align-items: center; gap: 10px; font: 800 1.25rem 'Sora', sans-serif; letter-spacing: -.03em; color: var(--text); }
    .brand img { border-radius: 50%; }
    .dot { color: var(--brand); }
    .actions { display: flex; align-items: center; gap: 8px; }
    .wrap { max-width: 640px; margin: 0 auto; padding: 8px 16px calc(56px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 20px; }

    :host(.wide) .top { max-width: 1320px; padding: calc(18px + env(safe-area-inset-top, 0px)) 24px 18px; }
    :host(.wide) .brand { min-height: 44px; }
    :host(.wide) .brand img { width: 34px; height: 34px; }
    :host(.wide) .wrap { max-width: 1320px; padding: 4px 24px calc(48px + env(safe-area-inset-bottom, 0px)); display: block; }
    @media (max-width: 640px) {
      :host(.wide) .top { padding: calc(12px + env(safe-area-inset-top, 0px)) 16px 10px; }
      :host(.wide) .wrap { padding: 2px 16px calc(40px + env(safe-area-inset-bottom, 0px)); }
      /* 44 px touch target on phones */
      :host(.wide) .top ::ng-deep .icon-toggle { width: 44px; height: 44px; }
    }
  `,
})
export class PublicFrame {
  readonly wide = input(false);
}
