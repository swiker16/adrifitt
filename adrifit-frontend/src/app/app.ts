import { Component, DestroyRef, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { NotifyService } from './core/services/notify.service';
import { AppUpdater } from './core/pwa/app-updater';
import { ThemeService } from './core/services/theme.service';
import { ConfirmDialog } from './shared/components/confirm-dialog';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MatIconModule, ConfirmDialog],
  template: `
    <router-outlet />
    <app-confirm-dialog />
    @if (offline()) {
      <div class="offline-banner" role="status" aria-live="polite">
        <mat-icon>wifi_off</mat-icon>
        <span>Sin conexión. Los entrenos se guardan en el móvil y se envían al volver la red; otros cambios no se guardarán.</span>
      </div>
    }
  `,
})
export class App {
  /** Created at startup so the "automatic" theme follows the device live. */
  private readonly theme = inject(ThemeService);
  private readonly notify = inject(NotifyService);

  /** The device has no connection: a banner says so (saving would fail anyway). */
  readonly offline = signal(typeof navigator !== 'undefined' && navigator.onLine === false);

  constructor() {
    // Always on the latest deployed version, without reinstalling the app.
    inject(AppUpdater).start();
    const lost = () => this.offline.set(true);
    const back = () => {
      if (this.offline()) this.notify.success('Conexión recuperada');
      this.offline.set(false);
    };
    window.addEventListener('offline', lost);
    window.addEventListener('online', back);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('offline', lost);
      window.removeEventListener('online', back);
    });
  }
}
