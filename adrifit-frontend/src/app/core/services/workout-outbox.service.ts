import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SaveWorkoutLogRequest, WorkoutLog } from '../../shared/models/workout-log.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { NotifyService } from './notify.service';
import { WorkoutLogService } from './workout-log.service';

/** A workout saved on the phone while there was no connection, waiting to reach the server. */
export interface PendingWorkout {
  id: string;
  request: SaveWorkoutLogRequest;
  /** Log being edited (PUT) or null for a new one. */
  editingId: number | null;
  dayName: string;
  queuedAt: number;
  /** Why the server refused it (it stays until the client retries or discards it). */
  error?: string;
}

/** The request never reached the server (no signal, server restarting behind the proxy). */
export function isNetworkError(err: unknown): boolean {
  return err instanceof HttpErrorResponse && (err.status === 0 || (err.status >= 502 && err.status <= 504));
}

/**
 * Workouts logged without connection (gyms in basements): kept in localStorage per user and sent
 * in order when the connection comes back, when the app opens and every minute while it's open.
 * A refused one (e.g. that day was already logged) stays with its error until retried or discarded.
 */
@Injectable({ providedIn: 'root' })
export class WorkoutOutbox {
  private readonly auth = inject(AuthService);
  private readonly logService = inject(WorkoutLogService);
  private readonly notify = inject(NotifyService);

  private readonly _pending = signal<PendingWorkout[]>([]);
  readonly pending = this._pending.asReadonly();
  readonly sending = signal(false);
  /** Each workout the server accepted, so open pages can show it. */
  readonly sent = new Subject<WorkoutLog>();

  private userId: number | null = null;

  constructor() {
    effect(() => {
      this.userId = this.auth.user()?.userId ?? null;
      this._pending.set(this.read());
      this.flush();
    });
    const online = () => this.flush();
    window.addEventListener('online', online);
    const timer = setInterval(() => this.flush(), 60_000);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', online);
      clearInterval(timer);
    });
  }

  add(request: SaveWorkoutLogRequest, editingId: number | null, dayName: string): void {
    const item: PendingWorkout = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      request,
      editingId,
      dayName,
      queuedAt: Date.now(),
    };
    // Editing the same log twice offline: only the last version matters.
    this.update((list) => [...list.filter((p) => editingId === null || p.editingId !== editingId), item]);
  }

  discard(id: string): void {
    this.update((list) => list.filter((p) => p.id !== id));
  }

  retry(id: string): void {
    this.update((list) => list.map((p) => (p.id === id ? { ...p, error: undefined } : p)));
    this.flush();
  }

  /** Sends what's waiting, oldest first; stops at the first one that can't reach the server. */
  flush(): void {
    if (this.sending() || this.userId === null) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const next = this._pending().find((p) => !p.error);
    if (!next) return;
    this.sending.set(true);
    const call = next.editingId
      ? this.logService.update(next.editingId, next.request)
      : this.logService.create(next.request);
    call.subscribe({
      next: (log) => {
        this.sending.set(false);
        this.discard(next.id);
        this.notify.success(`Entreno de ${next.dayName || 'día ' + next.request.dayNumber} enviado`);
        this.sent.next(log);
        this.flush();
      },
      error: (err: HttpErrorResponse) => {
        this.sending.set(false);
        if (isNetworkError(err) || err.status === 401) return; // still offline / signed out: try later
        const error = apiErrorMessage(err, 'No se pudo enviar el entreno.');
        this.update((list) => list.map((p) => (p.id === next.id ? { ...p, error } : p)));
        this.notify.error(`El entreno guardado en el móvil no se pudo enviar: ${error}`);
        this.flush();
      },
    });
  }

  private update(fn: (list: PendingWorkout[]) => PendingWorkout[]): void {
    const list = fn(this._pending());
    this._pending.set(list);
    this.write(list);
  }

  private key(): string | null {
    return this.userId === null ? null : `adrifit_workout_outbox_${this.userId}`;
  }

  private read(): PendingWorkout[] {
    const key = this.key();
    if (!key) return [];
    try {
      const list = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private write(list: PendingWorkout[]): void {
    const key = this.key();
    if (!key) return;
    try {
      if (list.length) localStorage.setItem(key, JSON.stringify(list));
      else localStorage.removeItem(key);
    } catch {
      // Storage full or blocked: the list still lives in memory until the app closes.
    }
  }
}
