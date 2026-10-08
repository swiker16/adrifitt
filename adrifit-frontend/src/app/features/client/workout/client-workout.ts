import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { WorkoutService } from '../../../core/services/workout.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import { isoDate, saveBlob } from '../../../shared/utils/download';
import { ClientWorkout, WorkoutExercise } from '../../../shared/models/workout.model';
import { ExerciseBlocks } from '../../../shared/components/exercise-blocks';

export interface DayGroup {
  /** 0 = routine without days (a single list of exercises). */
  dayNumber: number;
  dayName: string;
  exercises: WorkoutExercise[];
}

/** Exercises ticked today, per day of the routine: adrifit_workout_done_<user>_<yyyy-mm-dd>_<day>. */
const DONE_PREFIX = 'adrifit_workout_done_';

@Component({
  selector: 'app-client-workout',
  imports: [MatIconModule, DatePipe, RouterLink, ExerciseBlocks],
  templateUrl: './client-workout.html',
  styleUrl: './client-workout.scss',
})
export class ClientWorkoutView {
  private readonly workoutService = inject(WorkoutService);
  private readonly dashboardService = inject(DashboardService);
  private readonly notify = inject(NotifyService);
  private readonly auth = inject(AuthService);

  readonly clientWorkout = signal<ClientWorkout | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly pdfExportEnabled = signal(false);
  readonly exporting = signal(false);

  /** Today's date when the page opened: the ticks are for today's session only. */
  private readonly today = isoDate();
  private readonly userKey = `${DONE_PREFIX}${this.auth.user()?.userId ?? 'anon'}_`;
  /** Ticked exercise ids per day number (today). */
  readonly done = signal<Record<number, number[]>>({});

  readonly groupedByDay = computed((): DayGroup[] => {
    const exercises = [...(this.clientWorkout()?.workout.exercises ?? [])].sort((a, b) => a.orderIndex - b.orderIndex);
    if (!exercises.length) return [];
    if (!exercises.some((e) => e.dayNumber != null)) {
      return [{ dayNumber: 0, dayName: 'Ejercicios', exercises }];
    }
    const map = new Map<number, DayGroup>();
    for (const ex of exercises) {
      const day = ex.dayNumber ?? 0;
      if (!map.has(day)) {
        map.set(day, { dayNumber: day, dayName: ex.dayName ?? `Día ${day}`, exercises: [] });
      }
      map.get(day)!.exercises.push(ex);
    }
    return Array.from(map.values()).sort((a, b) => a.dayNumber - b.dayNumber);
  });

  constructor() {
    this.pruneOldTicks();
    this.workoutService.getMyWorkout().subscribe({
      next: (cw) => {
        this.clientWorkout.set(cw);
        this.loadTicks();
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
    this.dashboardService.getClientDashboard().subscribe({
      next: (d) => this.pdfExportEnabled.set(!!d.pdfExportEnabled),
      error: () => this.pdfExportEnabled.set(false),
    });
  }

  // ── "Marcar como completado" (kept on the phone, only for today) ─────────

  isDone(day: DayGroup, ex: WorkoutExercise): boolean {
    return ex.id != null && (this.done()[day.dayNumber] ?? []).includes(ex.id);
  }

  doneCount(day: DayGroup): number {
    return day.exercises.filter((e) => this.isDone(day, e)).length;
  }

  allDone(day: DayGroup): boolean {
    return day.exercises.length > 0 && this.doneCount(day) === day.exercises.length;
  }

  toggleDone(day: DayGroup, ex: WorkoutExercise): void {
    if (ex.id == null) return;
    const current = this.done()[day.dayNumber] ?? [];
    const next = current.includes(ex.id) ? current.filter((id) => id !== ex.id) : [...current, ex.id];
    this.done.update((d) => ({ ...d, [day.dayNumber]: next }));
    try {
      const key = this.tickKey(day.dayNumber);
      if (next.length) localStorage.setItem(key, JSON.stringify(next));
      else localStorage.removeItem(key);
    } catch {
      // Storage blocked (private mode): the ticks just last while the page is open.
    }
  }

  private tickKey(dayNumber: number): string {
    return `${this.userKey}${this.today}_${dayNumber}`;
  }

  private loadTicks(): void {
    const ticks: Record<number, number[]> = {};
    for (const day of this.groupedByDay()) {
      try {
        const raw = localStorage.getItem(this.tickKey(day.dayNumber));
        const ids = raw ? (JSON.parse(raw) as unknown) : null;
        if (Array.isArray(ids)) ticks[day.dayNumber] = ids.filter((id): id is number => typeof id === 'number');
      } catch {
        // Unreadable value: start the day without ticks.
      }
    }
    this.done.set(ticks);
  }

  /** Ticks of previous days are not needed any more. */
  private pruneOldTicks(): void {
    try {
      const old: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(this.userKey) && !key.startsWith(`${this.userKey}${this.today}_`)) old.push(key);
      }
      old.forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }

  // ── PDF ─────────────────────────────────────────────────────────────────

  exportPdf(): void {
    const cw = this.clientWorkout();
    if (!cw || !this.pdfExportEnabled() || this.exporting()) return;
    this.exporting.set(true);
    this.workoutService.downloadPdf(cw.workout.id, cw.clientId).subscribe({
      next: (blob) => {
        this.exporting.set(false);
        saveBlob(blob, `rutina-${cw.workout.name.replace(/\s+/g, '-').toLowerCase()}.pdf`);
      },
      error: (err: HttpErrorResponse) => {
        this.exporting.set(false);
        const fallback =
          err.status === 403 ? 'La exportación a PDF no está incluida en tu plan.' : 'No se pudo exportar el PDF.';
        // With responseType 'blob' the JSON error body arrives as a Blob: read it to show the backend message.
        if (err.error instanceof Blob) {
          err.error
            .text()
            .then((txt) => {
              try {
                const body = JSON.parse(txt);
                this.notify.error({ status: err.status, error: body }, fallback);
              } catch {
                this.notify.error(fallback);
              }
            })
            .catch(() => this.notify.error(fallback));
        } else {
          this.notify.error(err, fallback);
        }
      },
    });
  }
}
