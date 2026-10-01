import { ErrorHandler, Injectable, Injector, NgZone, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatSnackBar } from '@angular/material/snack-bar';
import { apiErrorMessage } from '../shared/utils/download';

/**
 * Last line of defence: errors no screen handled still tell the user something.
 * - A failed API call without its own handling → the reason (no internet, server down…).
 * - A screen that can't load after a new version was deployed (old files gone) → offer to update.
 * - Any other crash → "algo ha fallado", at most every few seconds so it never floods.
 * Expired sessions are left to the auth interceptor (it sends the user to the login).
 */
@Injectable()
export class AppErrorHandler implements ErrorHandler {
  private readonly injector = inject(Injector);
  private readonly zone = inject(NgZone);
  private lastShown = 0;

  handleError(error: unknown): void {
    console.error(error);
    const err = unwrap(error);
    if (err instanceof HttpErrorResponse) {
      if (err.status === 401) return;
      this.show(apiErrorMessage(err, 'No se pudo completar la acción.'));
      return;
    }
    const message = String((err as { message?: string })?.message ?? err ?? '');
    if (IGNORED.test(message)) return;
    if (NEW_VERSION.test(message)) {
      this.show('Hay una versión nueva de la app. Actualiza para continuar.', 'Actualizar', () => location.reload(), true);
      return;
    }
    this.show('Algo ha fallado en esta pantalla. Si se repite, cierra y vuelve a abrir la app.');
  }

  private show(message: string, action = 'Cerrar', onAction?: () => void, force = false): void {
    const now = Date.now();
    if (!force && now - this.lastShown < 5000) return;
    this.lastShown = now;
    this.zone.run(() => {
      const ref = this.injector.get(MatSnackBar).open(message, action, { duration: onAction ? 0 : 7000, panelClass: 'snack-error' });
      if (onAction) ref.onAction().subscribe(onAction);
    });
  }
}

/** Promise rejections come wrapped. */
function unwrap(error: unknown): unknown {
  const e = error as { rejection?: unknown; promise?: unknown };
  return e && typeof e === 'object' && 'rejection' in e ? e.rejection : error;
}

/** A lazy screen's file no longer exists (a new version was deployed while the app was open). */
const NEW_VERSION = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed/i;
/** Browser noise that doesn't affect the user. */
const IGNORED = /ResizeObserver loop|NotAllowedError|AbortError|The operation was aborted|Non-Error promise rejection/i;
