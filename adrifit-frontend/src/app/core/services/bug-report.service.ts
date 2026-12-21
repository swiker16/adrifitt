import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { safePath } from '../safe-path';

/** The last crash the app recorded (see AppErrorHandler), sent with a report while it is recent. */
const LAST_ERROR_KEY = 'adrifit_last_error';
const LAST_ERROR_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * "Reportar un error": the dialog (BugReportDialog, in both layouts) opens from the menu or from the
 * "Algo ha fallado" message. The report is emailed to whoever maintains the app with the screen,
 * the device and the last error, so the bug can be fixed instead of guessed.
 */
@Injectable({ providedIn: 'root' })
export class BugReportService {
  private readonly http = inject(HttpClient);

  /** The dialog is open; `afterCrash` = opened from the "Algo ha fallado" message. */
  readonly open = signal<{ afterCrash: boolean } | null>(null);

  show(afterCrash = false): void {
    this.open.set({ afterCrash });
  }

  close(): void {
    this.open.set(null);
  }

  send(description: string, screenshot: File | null): Observable<void> {
    const fd = new FormData();
    fd.append('description', description);
    fd.append('page', safePath());
    fd.append('userAgent', navigator.userAgent.slice(0, 400));
    fd.append('screen', `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio || 1}x`);
    fd.append('standalone', String(matchMedia('(display-mode: standalone)').matches
      || (navigator as Navigator & { standalone?: boolean }).standalone === true));
    const lastError = recentError();
    if (lastError) fd.append('lastError', lastError);
    if (screenshot) fd.append('screenshot', screenshot);
    return this.http.post<void>(`${API_BASE_URL}/bug-reports`, fd);
  }
}

function recentError(): string | null {
  try {
    const raw = localStorage.getItem(LAST_ERROR_KEY);
    if (!raw) return null;
    const e = JSON.parse(raw) as { message?: string; stack?: string; url?: string; at?: string };
    const at = e.at ? Date.parse(e.at) : NaN;
    if (!(Date.now() - at < LAST_ERROR_MAX_AGE_MS)) return null;
    return `${e.at} en ${e.url ?? '?'}\n${e.message ?? ''}\n${e.stack ?? ''}`.slice(0, 2600);
  } catch {
    return null;
  }
}
