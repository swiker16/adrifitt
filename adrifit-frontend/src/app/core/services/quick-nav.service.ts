import { Injectable, effect, signal } from '@angular/core';

const KEY = 'adrifit_quick_nav';

/**
 * Client's bottom bar of quick shortcuts (Panel, Rutina, Entreno, Dieta, Chat): it can be hidden in
 * Ajustes (the same shortcuts are in the menu). Saved on this device, like the theme.
 */
@Injectable({ providedIn: 'root' })
export class QuickNavService {
  readonly enabled = signal(read());

  constructor() {
    effect(() => {
      const on = this.enabled();
      try {
        if (on) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, 'off');
      } catch {
        // storage blocked: the choice lasts until the app is closed
      }
      // The iOS bottom band takes the bar's colour only while the bar is shown (styles.scss).
      document.documentElement.classList.toggle('quick-nav-off', !on);
    });
  }

  set(on: boolean): void {
    this.enabled.set(on);
  }
}

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}
