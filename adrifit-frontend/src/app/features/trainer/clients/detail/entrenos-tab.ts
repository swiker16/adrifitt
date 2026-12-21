import { Component, ElementRef, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { LineChart } from '../../../../shared/components/line-chart';
import { LoadsDashboard } from '../../../../shared/components/loads-dashboard';
import { ClientDetailStore, TrainingView } from './client-detail.store';
import { revealOnRequest } from './reveal';
import { ExerciseSession, RoutineExercise } from './routine-progress';
import { SetValue } from '../../../../shared/models/workout-log.model';

/**
 * "Entrenos" tab of the client's file: what the client logs in each workout, to follow their
 * evolution. By routine (each day and exercise: what was prescribed and the sets of every session), loads (panel and last session of each exercise), progression of one exercise and every
 * session with its sets.
 */
@Component({
  selector: 'app-client-entrenos-tab',
  imports: [DatePipe, DecimalPipe, FormsModule, MatIconModule, LineChart, LoadsDashboard],
  templateUrl: './entrenos-tab.html',
  styleUrl: './entrenos-tab.scss',
})
export class EntrenosTab {
  readonly s = inject(ClientDetailStore);

  readonly views: { key: TrainingView; label: string }[] = [
    { key: 'rutina', label: 'Rutina' },
    { key: 'cargas', label: 'Cargas' },
    { key: 'progresion', label: 'Progresión' },
    { key: 'sesiones', label: 'Sesiones' },
  ];

  constructor() {
    revealOnRequest(inject(ElementRef));
  }

  /** Sessions shown of each exercise in "Por rutina" until it is opened. */
  readonly rowsShown = 4;
  /** Exercises of "Por rutina" showing all their sessions. */
  readonly open = signal<Set<string>>(new Set());
  /** Some set of the day shown has fewer reps than prescribed (legend). */
  readonly hasShort = computed(() =>
    (this.s.routineDay()?.exercises ?? []).some((e) => e.sessions.some((ss) => ss.sets.some((st) => this.isShort(e, st)))),
  );

  cols(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i + 1);
  }

  shown(e: RoutineExercise): ExerciseSession[] {
    return this.open().has(e.key) ? e.sessions : e.sessions.slice(0, this.rowsShown);
  }

  isShort(e: RoutineExercise, st: SetValue): boolean {
    return e.minReps !== null && st.reps !== null && st.reps < e.minReps;
  }

  toggleRows(key: string): void {
    const next = new Set(this.open());
    if (!next.delete(key)) next.add(key);
    this.open.set(next);
  }

  pickRoutine(id: number): void {
    this.s.routineId.set(id);
    this.s.routineDayNumber.set(null);
  }

  toggleLog(id: number): void {
    this.s.expandedLogId.set(this.s.expandedLogId() === id ? null : id);
  }
}
