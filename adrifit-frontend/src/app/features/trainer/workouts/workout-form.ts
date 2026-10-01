import { apiErrorMessage } from '../../../shared/utils/download';
import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { autosaveForm, drafts } from '../../../shared/utils/drafts';
import { FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { WorkoutService } from '../../../core/services/workout.service';
import { WorkoutExercise } from '../../../shared/models/workout.model';

@Component({
  selector: 'app-workout-form',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DraftNotice],
  templateUrl: './workout-form.html',
  styleUrl: './workout-form.scss',
})
export class WorkoutForm {
  private readonly fb = inject(FormBuilder);
  private readonly workoutService = inject(WorkoutService);
  private readonly router = inject(Router);

  readonly id = input<string | undefined>(undefined);

  readonly saving = signal(false);
  readonly loadingEdit = signal(false);
  readonly serverError = signal<string | null>(null);
  /** When the form was recovered from a draft (notice with "Descartar"). */
  readonly draftAt = signal<number | null>(null);
  private readonly draftName = () => `workout-${this.id() ?? 'new'}`;

  readonly form: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: [''],
    objective: [''],
    daysPerWeek: [null],
    days: this.fb.array([]),
  });

  get days(): FormArray {
    return this.form.get('days') as FormArray;
  }

  dayExercises(dayIndex: number): FormArray {
    return this.days.at(dayIndex).get('exercises') as FormArray;
  }

  get isEdit(): boolean {
    return !!this.id();
  }

  constructor() {
    queueMicrotask(() => {
      if (this.isEdit) {
        this.loadForEdit(Number(this.id()));
      } else if (!this.restoreDraft()) {
        this.addDay();
      }
    });
    autosaveForm(this.form, this.draftName, inject(DestroyRef));
  }

  /** Unsaved changes from a previous visit (the form keeps saving them while you type). */
  private restoreDraft(): boolean {
    type RawDay = { dayName: string; dayNumber: number | null; exercises: Partial<WorkoutExercise>[] };
    const d = drafts.load<{ name: string; description: string; objective: string; daysPerWeek: number | null; days: RawDay[] }>(this.draftName());
    if (!d || !d.value.days?.length) return false;
    this.days.clear();
    for (const day of d.value.days) {
      const dayGroup = this.buildDayGroup(day.dayName, day.dayNumber);
      const exArray = dayGroup.get('exercises') as FormArray;
      (day.exercises ?? []).forEach((e) => exArray.push(this.buildExerciseGroup(e)));
      this.days.push(dayGroup);
    }
    this.form.patchValue({ name: d.value.name, description: d.value.description, objective: d.value.objective, daysPerWeek: d.value.daysPerWeek });
    this.form.markAsDirty();
    this.draftAt.set(d.savedAt);
    return true;
  }

  discardDraft(): void {
    drafts.clear(this.draftName());
    this.draftAt.set(null);
    this.days.clear();
    this.form.reset();
    if (this.isEdit) {
      this.loadForEdit(Number(this.id()), false);
    } else {
      this.addDay();
    }
    this.form.markAsPristine();
  }

  private loadForEdit(id: number, withDraft = true): void {
    this.loadingEdit.set(true);
    this.workoutService.findById(id).subscribe({
      next: (w) => {
        this.form.patchValue({ name: w.name, description: w.description, objective: w.objective, daysPerWeek: w.daysPerWeek });
        if (w.exercises.length > 0) {
          // Group by dayNumber
          const grouped = new Map<number, WorkoutExercise[]>();
          for (const ex of w.exercises) {
            const day = ex.dayNumber ?? 1;
            if (!grouped.has(day)) grouped.set(day, []);
            grouped.get(day)!.push(ex);
          }
          const sorted = Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
          for (const [dayNum, exs] of sorted) {
            const dayName = exs[0].dayName ?? `Día ${dayNum}`;
            const dayGroup = this.buildDayGroup(dayName, dayNum);
            const exArray = dayGroup.get('exercises') as FormArray;
            exs.forEach(e => exArray.push(this.buildExerciseGroup(e)));
            this.days.push(dayGroup);
          }
        } else {
          this.addDay();
        }
        this.form.markAsPristine();
        if (withDraft) this.restoreDraft();
        this.loadingEdit.set(false);
      },
      error: () => { this.loadingEdit.set(false); this.serverError.set('No se pudo cargar la rutina.'); },
    });
  }

  /** dayNumber is kept as loaded (e.g. days 1, 2, 3, 5, 6 with day 4 off); new days get the next free number. */
  private buildDayGroup(dayName = '', dayNumber: number | null = null): FormGroup {
    return this.fb.group({
      dayName: [dayName, Validators.required],
      dayNumber: [dayNumber],
      exercises: this.fb.array([]),
    });
  }

  private buildExerciseGroup(data?: Partial<WorkoutExercise>): FormGroup {
    return this.fb.group({
      exerciseName: [data?.exerciseName ?? '', Validators.required],
      warmUpSets:   [data?.warmUpSets ?? ''],
      approxReps:   [data?.approxReps ?? ''],
      sets:         [data?.sets ?? 3, [Validators.required, Validators.min(1)]],
      reps:         [data?.reps ?? null],
      rir:          [data?.rir ?? null, [Validators.min(0), Validators.max(10)]],
      restSeconds:  [data?.restSeconds ?? null, [Validators.min(0), Validators.max(900)]],
      notes:        [data?.notes ?? ''],
      orderIndex:   [0],
    });
  }

  addDay(): void {
    const dayGroup = this.buildDayGroup();
    const exArr = dayGroup.get('exercises') as FormArray;
    exArr.push(this.buildExerciseGroup());
    this.days.push(dayGroup);
  }

  removeDay(i: number): void {
    if (this.days.length <= 1) return;
    this.days.removeAt(i);
  }

  addExerciseToDay(dayIndex: number): void {
    this.dayExercises(dayIndex).push(this.buildExerciseGroup());
  }

  removeExerciseFromDay(dayIndex: number, exIndex: number): void {
    this.dayExercises(dayIndex).removeAt(exIndex);
  }

  moveUp(dayIndex: number, i: number): void {
    if (i === 0) return;
    const arr = this.dayExercises(dayIndex);
    const a = arr.at(i); const b = arr.at(i - 1);
    arr.setControl(i, b); arr.setControl(i - 1, a);
  }

  moveDown(dayIndex: number, i: number): void {
    const arr = this.dayExercises(dayIndex);
    if (i === arr.length - 1) return;
    const a = arr.at(i); const b = arr.at(i + 1);
    arr.setControl(i, b); arr.setControl(i + 1, a);
  }

  submit(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    this.serverError.set(null);
    const raw = this.form.getRawValue();
    // Flatten days → exercises with dayNumber + dayName
    const exercises: WorkoutExercise[] = [];
    let globalOrder = 0;
    const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
    const num = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v));
    // Keep the loaded day numbers; new days take the next free number.
    const used = new Set<number>();
    let next = Math.max(0, ...raw.days.map((d: { dayNumber: number | null }) => d.dayNumber ?? 0)) + 1;
    raw.days.forEach((day: { dayName: string; dayNumber: number | null; exercises: Partial<WorkoutExercise>[] }) => {
      let dayNumber = day.dayNumber;
      if (dayNumber == null || used.has(dayNumber)) dayNumber = next++;
      used.add(dayNumber);
      day.exercises.forEach((ex: Partial<WorkoutExercise>) => {
        exercises.push({
          ...ex,
          exerciseName: (ex.exerciseName ?? '').trim(),
          warmUpSets: blank(ex.warmUpSets),
          approxReps: blank(ex.approxReps),
          notes: blank(ex.notes),
          reps: num(ex.reps),
          rir: num(ex.rir),
          restSeconds: num(ex.restSeconds),
          dayNumber,
          dayName: day.dayName,
          orderIndex: globalOrder++,
        } as WorkoutExercise);
      });
    });
    const payload = { name: raw.name, description: raw.description, objective: raw.objective, daysPerWeek: raw.days.length, exercises };
    const obs = this.isEdit
      ? this.workoutService.update(Number(this.id()), payload)
      : this.workoutService.create(payload);
    obs.subscribe({
      next: (w) => {
        drafts.clear(this.draftName());
        this.router.navigate(['/trainer/workouts', w.id]);
      },
      error: (err) => { this.saving.set(false); this.serverError.set(apiErrorMessage(err, 'No se pudo guardar la rutina.')); },
    });
  }
}
