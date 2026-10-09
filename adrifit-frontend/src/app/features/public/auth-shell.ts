import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ThemeToggle } from '../../shared/components/theme-toggle';

/**
 * Account pages without a session (mockups 55-57: recuperar, restablecer, activar): logo and theme on top,
 * one narrow column below. The column is a flex column, so a last child with `margin-top: auto` sits at
 * the bottom of the screen when the content is shorter.
 */
@Component({
  selector: 'app-auth-shell',
  imports: [RouterLink, ThemeToggle],
  template: `
    <header class="top">
      <a routerLink="/" class="brand" aria-label="AdriFitt, inicio">
        <img src="brand/logo-96.png" alt="" width="30" height="30" />
        <span>Adri<em>Fitt</em></span>
      </a>
      <app-theme-toggle variant="icon" />
    </header>
    <main class="col"><ng-content /></main>
  `,
  styles: `
    :host {
      display: flex; flex-direction: column; min-height: 100vh; min-height: var(--app-vh);
      background:
        radial-gradient(clamp(280px, 72vw, 640px) 230px at 50% 30px, color-mix(in srgb, var(--brand) 18%, transparent), transparent),
        var(--canvas);
    }
    .top {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      width: 100%; max-width: 476px; margin: 0 auto; padding: calc(6px + env(safe-area-inset-top, 0px)) 18px 4px;
    }
    .brand {
      display: inline-flex; align-items: center; gap: 9px; min-height: 44px;
      font: 800 18px/1 'Sora', sans-serif; letter-spacing: -.03em; color: var(--text);
    }
    .brand img { border-radius: 50%; box-shadow: 0 6px 16px -6px color-mix(in srgb, var(--brand) 70%, transparent); }
    .brand em { font-style: normal; color: var(--brand); }
    .top ::ng-deep .icon-toggle { width: 44px; height: 44px; border-radius: 14px; box-shadow: var(--shadow-sm); }
    .top ::ng-deep .icon-toggle:focus-visible { box-shadow: var(--ring); }
    .col {
      flex: 1; width: 100%; max-width: 476px; min-width: 0; margin: 0 auto;
      display: flex; flex-direction: column;
      padding: 18px 18px calc(30px + env(safe-area-inset-bottom, 0px));
    }
    @media (min-width: 900px) {
      .top { max-width: 1080px; padding: 22px 32px 4px; }
      .col { padding-top: clamp(12px, 4vh, 56px); padding-bottom: 24px; }
    }
  `,
})
export class AuthShell {}
