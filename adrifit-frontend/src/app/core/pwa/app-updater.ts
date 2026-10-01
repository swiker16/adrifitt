import { ApplicationRef, Injectable, NgZone, inject } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { MatSnackBar } from '@angular/material/snack-bar';
import { filter, first } from 'rxjs/operators';

/** How often an open app asks the server whether there is a new version. */
const CHECK_EVERY_MS = 15 * 60 * 1000;
/** Right after opening the app nobody has typed anything yet: a new version is applied straight away. */
const JUST_OPENED_MS = 15 * 1000;

/**
 * Keeps the installed app (and the browser tab) always on the latest deployed version, without
 * uninstalling it: it checks on start, every time the app comes back to the foreground and every
 * 15 minutes. A new version is applied at once when the app has just been opened, the next time it
 * comes back from the background, or when the user taps "Actualizar". Forms keep their drafts, so
 * reloading never loses what was being written.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdater {
  private readonly sw = inject(SwUpdate);
  private readonly appRef = inject(ApplicationRef);
  private readonly snackBar = inject(MatSnackBar);
  private readonly zone = inject(NgZone);

  private readonly startedAt = Date.now();
  private pending = false;
  private applying = false;

  start(): void {
    if (!this.sw.isEnabled) return;

    this.sw.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => this.onNewVersion());
    // The cached version can't be used any more (e.g. its files were removed from the server).
    this.sw.unrecoverable.subscribe(() => location.reload());

    this.appRef.isStable.pipe(first((stable) => stable)).subscribe(() => this.check());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (this.pending) this.apply();
      else this.check();
    });
    this.zone.runOutsideAngular(() => setInterval(() => this.check(), CHECK_EVERY_MS));
  }

  private check(): void {
    this.sw.checkForUpdate().catch(() => undefined);
  }

  private onNewVersion(): void {
    if (Date.now() - this.startedAt < JUST_OPENED_MS) {
      this.apply();
      return;
    }
    this.pending = true;
    this.zone.run(() => {
      this.snackBar
        .open('Hay una versión nueva de la app.', 'Actualizar', { duration: 0, panelClass: 'snack-success' })
        .onAction()
        .subscribe(() => this.apply());
    });
  }

  private apply(): void {
    if (this.applying) return;
    this.applying = true;
    this.sw.activateUpdate().catch(() => undefined).finally(() => location.reload());
  }
}
