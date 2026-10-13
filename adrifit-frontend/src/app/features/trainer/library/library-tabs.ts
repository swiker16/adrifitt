import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

/**
 * Segmented control of the trainer's library: Rutinas · Dietas · Alimentos · Recetas · Vídeos · Cuestionarios. Each
 * segment is a child route of /trainer/biblioteca; the page of each one places it in its toolbar.
 */
@Component({
  selector: 'app-library-tabs',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="seg" aria-label="Secciones de la biblioteca">
      @for (t of tabs; track t.path) {
        <a [routerLink]="'/trainer/biblioteca/' + t.path" routerLinkActive="on" ariaCurrentWhenActive="page">{{ t.label }}</a>
      }
    </nav>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .seg {
      display: inline-flex; gap: 2px; padding: 3px; border-radius: 12px; background: var(--ink-100);
      font-size: 0.8125rem; font-weight: 600; max-width: 100%;
    }
    a {
      display: inline-flex; align-items: center; justify-content: center; min-height: 34px; padding: 0 14px;
      border-radius: 9px; color: var(--text-muted); white-space: nowrap; transition: background 0.2s, color 0.2s;
    }
    a:hover { color: var(--text); }
    a.on { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); }
    :host-context(html[data-theme='dark']) a.on { background: var(--ink-200); }
    @media (max-width: 640px) {
      :host { width: 100%; }
      /* Too many sections for a phone: they scroll sideways instead of being cut. */
      .seg { display: flex; width: 100%; overflow-x: auto; scrollbar-width: none; }
      .seg::-webkit-scrollbar { display: none; }
      a { flex: 1 0 auto; padding: 0 10px; }
    }
    @media (pointer: coarse) {
      a { min-height: 44px; }
    }
  `,
})
export class LibraryTabs {
  readonly tabs = [
    { path: 'rutinas', label: 'Rutinas' },
    { path: 'dietas', label: 'Dietas' },
    { path: 'alimentos', label: 'Alimentos' },
    { path: 'recetas', label: 'Recetas' },
    { path: 'videos', label: 'Vídeos' },
    { path: 'cuestionarios', label: 'Cuestionarios' },
  ];
}
