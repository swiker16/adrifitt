import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/**
 * "Cobros · Planes": one menu entry for the trainer's billing, two pages (screens 31 and 32).
 * Links with aria-current, so the back button and the menu keep working as before.
 */
@Component({
  selector: 'app-billing-tabs',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="seg" aria-label="Cobros y planes">
      <a routerLink="/trainer/payments" routerLinkActive="on" ariaCurrentWhenActive="page">Cobros</a>
      <a routerLink="/trainer/plans" routerLinkActive="on" ariaCurrentWhenActive="page">Planes</a>
    </nav>
  `,
  styles: `
    :host { display: block; }
    .seg {
      display: inline-flex; gap: 2px; padding: 3px; border-radius: 12px;
      background: var(--ink-100); font-size: 13px; font-weight: 600;
    }
    a {
      display: inline-flex; align-items: center; padding: 7px 14px; border-radius: 9px; line-height: 1.25;
      color: var(--text-muted); transition: color .15s, background .15s, box-shadow .15s;
    }
    a:hover { color: var(--text); }
    a.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); }
    a:focus-visible { box-shadow: var(--ring); }
    :host-context(html[data-theme='dark']) a.on { background: var(--ink-200); box-shadow: none; }
    @media (pointer: coarse), (max-width: 640px) {
      a { min-height: 44px; padding: 0 18px; }
    }
  `,
})
export class BillingTabs {}
