import { ErrorHandler, Injectable, Injector, NgZone, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MatSnackBar } from '@angular/material/snack-bar';
import { apiErrorMessage } from '../shared/utils/download';
import { AuthService } from './auth/auth.service';
import { BugReportService } from './services/bug-report.service';
import { safePath } from './safe-path';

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
    const stack = String((err as { stack?: string })?.stack ?? '');
    if (IGNORED.test(message)) return;
    if (NEW_VERSION.test(message)) {
      this.show('Hay una versión nueva de la app. Actualiza para continuar.', 'Actualizar', () => location.reload(), true);
      return;
    }
    // Errors of other code running in the page (Safari extensions, content blockers, translators…)
    // or of a connection that dropped: not our screen, the user isn't told.
    if (!isOurs(stack)) return;
    report(message, stack);
    // Signed in: the message offers to tell us what happened ("Reportar un error", emailed with this error).
    if (this.injector.get(AuthService).isAuthenticated()) {
      this.show('Algo ha fallado en esta pantalla. Si se repite, cuéntanos qué ha pasado.', 'Reportar',
        () => this.injector.get(BugReportService).show(true), false, false);
      return;
    }
    this.show('Algo ha fallado en esta pantalla. Si se repite, cierra y vuelve a abrir la app.');
  }

  /** `sticky`: stays until the action is pressed (an action that can't wait, like updating). */
  private show(message: string, action = 'Cerrar', onAction?: () => void, force = false, sticky = !!onAction): void {
    const now = Date.now();
    if (!force && now - this.lastShown < 5000) return;
    this.lastShown = now;
    this.zone.run(() => {
      const ref = this.injector.get(MatSnackBar).open(message, action, { duration: sticky ? 0 : 7000, panelClass: 'snack-error' });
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
/** Browser noise that doesn't affect the user (or a connection that dropped, already handled per screen). */
const IGNORED = /ResizeObserver loop|NotAllowedError|AbortError|The operation was aborted|Non-Error promise rejection|^Script error\.?$|Load failed|Failed to fetch|NetworkError|network connection was lost|cancelled|InvalidStateError/i;

/** The error comes from the app's own files (no stack = injected or cross-origin script). */
function isOurs(stack: string): boolean {
  if (!stack) return false;
  return stack.includes(location.origin) || /(?:^|[\s(@/])(?:main|chunk|polyfills)-[A-Z0-9]+\.js/.test(stack);
}

/**
 * Real errors are recorded on the server (log), with the screen and the phone, so they can be fixed
 * instead of guessed; the last one is also kept for the diagnostics panel (5 taps on the logo).
 */
function report(message: string, stack: string): void {
  const entry = { message: message.slice(0, 500), stack: stack.slice(0, 2000), url: safePath(), at: new Date().toISOString() };
  try {
    localStorage.setItem('adrifit_last_error', JSON.stringify(entry));
  } catch {
    // ignore
  }
  try {
    fetch('/api/public/client-errors', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ ...entry, userAgent: navigator.userAgent.slice(0, 300) }),
    }).catch(() => undefined);
  } catch {
    // ignore
  }
}
