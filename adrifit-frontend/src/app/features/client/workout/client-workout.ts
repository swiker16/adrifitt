import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, forkJoin, of } from 'rxjs';
import { WorkoutService } from '../../../core/services/workout.service';
import { WorkoutLogService } from '../../../core/services/workout-log.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import { isoDate, saveBlob } from '../../../shared/utils/download';
import { ClientWorkout, WorkoutExercise } from '../../../shared/models/workout.model';
import { WorkoutLog } from '../../../shared/models/workout-log.model';
import { ExerciseBlocks } from '../../../shared/components/exercise-blocks';
import { PlannerService } from '../../../core/services/planner.service';
import { WEEKDAYS, WeekPlan, dayForWeekday, weekdayOf } from '../../../shared/models/planner.model';
import { WeekEditor } from '../week/week-editor';
import { blockCodeChip, blockMeta } from '../../../shared/utils/blocks';
import { DemoVideoButton } from '../../../shared/components/demo-video-button';
import { QueuedVideoUpload, VideoUploadDialog } from '../../../shared/components/video-upload-dialog';
import { VideoUploadQueueService } from '../../../core/services/video-upload-queue.service';

export interface DayGroup {
  /** 0 = routine without days (a single list of exercises; the server logs it as day 1). */
  dayNumber: number;
  dayName: string;
  exercises: WorkoutExercise[];
}

/** A day of the routine in the chips: done this week, the one that is due, or neither. */
export interface DayChip {
  day: DayGroup;
  done: boolean;
  due: boolean;
}

/** A weekday in the chips when the client set "Mi semana": the routine day planned for it, or rest (day null). */
export interface WeekChip {
  weekday: number;
  /** "Lun", "Mar"… or "Hoy". */
  label: string;
  day: DayGroup | null;
  today: boolean;
  /** A session was logged on that date this week. */
  done: boolean;
}

const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Exercises ticked today, per day of the routine: adrifit_workout_done_<user>_<yyyy-mm-dd>_<day>. */
const DONE_PREFIX = 'adrifit_workout_done_';

/** Monday of the week of `d` (local time) as yyyy-mm-dd. */
function weekStartIso(d: Date = new Date()): string {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return isoDate(monday);
}

@Component({
  selector: 'app-client-workout',
  imports: [MatIconModule, DatePipe, RouterLink, ExerciseBlocks, WeekEditor, DemoVideoButton, VideoUploadDialog],
  templateUrl: './client-workout.html',
  styleUrl: './client-workout.scss',
})
export class ClientWorkoutView {
  private readonly workoutService = inject(WorkoutService);
  private readonly logService = inject(WorkoutLogService);
  private readonly dashboardService = inject(DashboardService);
  private readonly notify = inject(NotifyService);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly clientWorkout = signal<ClientWorkout | null>(null);

  /** «Enviar mi vídeo»: exercise whose video is being picked (the upload dialog opens over the routine). */
  readonly recordFor = signal<string | null>(null);
  readonly videoExercises = computed(() => [...new Set((this.clientWorkout()?.workout?.exercises ?? []).map((e) => e.exerciseName))]);
  private readonly videoUploads = inject(VideoUploadQueueService);

  /** The video uploads in the background (VideoUploadQueueService) while the routine stays on screen. */
  onVideoQueued({ upload, picker }: QueuedVideoUpload): void {
    this.videoUploads.enqueue(upload, picker);
    this.recordFor.set(null);
  }
  /** Logged sessions of the client (newest first): days done this week and the day that is due. */
  readonly logs = signal<WorkoutLog[]>([]);
  readonly loading = signal(true);
  /** The routine could not be loaded (not a 404 = no routine yet): offer to retry. */
  readonly loadError = signal(false);
  readonly pdfExportEnabled = signal(false);
  readonly exporting = signal(false);
  /** The lock of the PDF button was tapped: explain why it is locked. */
  readonly pdfHint = signal(false);

  /** Today's date when the page opened: the ticks are for today's session only. */
  readonly today = isoDate();
  private readonly weekStart = weekStartIso();
  private readonly userKey = `${DONE_PREFIX}${this.auth.user()?.userId ?? 'anon'}_`;
  /** Ticked exercise ids per day number (today). */
  readonly done = signal<Record<number, number[]>>({});
  /** Done exercises opened again by the client (they are folded into one row otherwise). */
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  /** Day picked in the chips (null: the one that is due). */
  readonly pickedDay = signal<number | null>(null);

  readonly groupedByDay = computed((): DayGroup[] => {
    const exercises = [...(this.clientWorkout()?.workout.exercises ?? [])].sort((a, b) => a.orderIndex - b.orderIndex);
    if (!exercises.length) return [];
    if (!exercises.some((e) => e.dayNumber != null)) {
      return [{ dayNumber: 0, dayName: 'Entrenamiento', exercises }];
    }
    const map = new Map<number, DayGroup>();
    for (const ex of exercises) {
      // Like the server (and the workout log): an exercise without day belongs to day 1.
      const day = ex.dayNumber ?? 1;
      if (!map.has(day)) map.set(day, { dayNumber: day, dayName: '', exercises: [] });
      const group = map.get(day)!;
      if (!group.dayName && ex.dayName?.trim()) group.dayName = ex.dayName.trim();
      group.exercises.push(ex);
    }
    for (const g of map.values()) if (!g.dayName) g.dayName = `Día ${g.dayNumber}`;
    return Array.from(map.values()).sort((a, b) => a.dayNumber - b.dayNumber);
  });

  /** The routine is split in days (chips shown). */
  readonly hasDays = computed(() => (this.groupedByDay()[0]?.dayNumber ?? 0) > 0);

  /** Logs of the routine assigned now (an older routine's logs don't count). */
  private readonly routineLogs = computed(() => {
    const id = this.clientWorkout()?.workout.id;
    return id == null ? [] : this.logs().filter((l) => l.workoutId === id);
  });

  /** Day numbers logged this week (Monday to today). */
  readonly doneThisWeek = computed(() => {
    const set = new Set<number>();
    for (const l of this.routineLogs()) {
      if (l.performedOn >= this.weekStart && l.performedOn <= this.today) set.add(l.dayNumber);
    }
    return set;
  });

  // ── "Mi semana": the client's days by weekday ──
  private readonly planner = inject(PlannerService);
  readonly week = signal<WeekPlan | null>(null);
  readonly editingWeek = signal(false);
  readonly weekSection = computed(() => {
    const s = this.week()?.workout;
    return s && s.planId === this.clientWorkout()?.workout.id ? s : null;
  });
  readonly weekConfigured = computed(() => !!this.weekSection()?.configured);
  /** Today by the client's week: a day number, 'REST', or null (no week: the days rotate). */
  readonly weekToday = computed(() => {
    const plan = dayForWeekday(this.weekSection(), weekdayOf());
    return plan === 'REST' || plan == null || this.groupedByDay().some((d) => d.dayNumber === plan) ? plan : null;
  });
  readonly restToday = computed(() => this.weekToday() === 'REST');
  /** The next training day of the week after today (for "Hoy descansas"). */
  readonly nextTraining = computed((): { weekday: string; wd: number; day: DayGroup } | null => {
    const today = weekdayOf();
    for (let k = 1; k <= 7; k++) {
      const wd = ((today - 1 + k) % 7) + 1;
      const n = dayForWeekday(this.weekSection(), wd);
      const day = typeof n === 'number' ? this.groupedByDay().find((d) => d.dayNumber === n) : undefined;
      if (day) return { weekday: k === 1 ? 'mañana' : 'el ' + WEEKDAYS[wd - 1].long.toLowerCase(), wd, day };
    }
    return null;
  });

  /** Weekdays a day of the routine is on ("L · J"), when the client set its week. */
  weekdaysOf(dayNumber: number): string {
    const s = this.weekSection();
    if (!s?.configured) return '';
    return s.week.filter((e) => e.dayNumber === dayNumber).map((e) => WEEKDAYS[e.weekday - 1].short).join(' · ');
  }

  onWeekSaved(plan: WeekPlan): void {
    this.week.set(plan);
    this.editingWeek.set(false);
    this.pickedDay.set(null);
    this.pickedWeekday.set(null);
  }

  // ── Chips by weekday (when "Mi semana" is set): Lun … Dom in order, rest days included ──
  private readonly todayWeekday = weekdayOf();
  /** Weekday picked in the chips (null: today, or the next training day when resting). */
  readonly pickedWeekday = signal<number | null>(null);

  readonly weekChips = computed((): WeekChip[] => {
    const s = this.weekSection();
    if (!s?.configured) return [];
    const monday = new Date(this.weekStart + 'T00:00:00');
    const logged = new Set(this.routineLogs().map((l) => l.performedOn));
    return [1, 2, 3, 4, 5, 6, 7].map((wd) => {
      const n = dayForWeekday(s, wd);
      const day = typeof n === 'number' ? (this.groupedByDay().find((d) => d.dayNumber === n) ?? null) : null;
      const date = new Date(monday);
      date.setDate(monday.getDate() + wd - 1);
      const today = wd === this.todayWeekday;
      return { weekday: wd, label: today ? 'Hoy' : WEEKDAY_SHORT[wd - 1], day, today, done: !!day && logged.has(isoDate(date)) };
    });
  });

  /** The weekday shown as selected: the one picked, else today (training) or the next training day (resting). */
  readonly selectedWeekday = computed((): number | null => {
    const picked = this.pickedWeekday();
    if (picked != null) return picked;
    if (typeof this.weekToday() === 'number') return this.todayWeekday;
    return this.nextTraining()?.wd ?? null;
  });

  pickWeekday(c: WeekChip): void {
    if (!c.day) return;
    this.pickedWeekday.set(c.weekday);
    this.pickDay(c.day.dayNumber);
  }

  onWeekKey(event: KeyboardEvent, index: number): void {
    const chips = this.weekChips();
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    for (let k = 1; k <= chips.length; k++) {
      const c = chips[(index + step * k + chips.length * 7) % chips.length];
      if (c.day) {
        this.pickWeekday(c);
        this.focusAfterRender(`week-tab-${c.weekday}`);
        return;
      }
    }
  }

  weekChipAria(c: WeekChip): string {
    const parts = [WEEKDAYS[c.weekday - 1].long + (c.today ? ', hoy' : '')];
    parts.push(c.day ? `día ${c.day.dayNumber}: ${c.day.dayName}` : 'descanso');
    if (c.done) parts.push('hecho');
    return parts.join(', ');
  }

  /** Today's day: the client's week when set; otherwise the day after the last one logged (the first one if none). */
  readonly dueDay = computed((): number | null => {
    const days = this.groupedByDay();
    if (!days.length) return null;
    const planned = this.weekToday();
    if (typeof planned === 'number') return planned;
    if (planned === 'REST') return this.nextTraining()?.day.dayNumber ?? days[0].dayNumber;
    const last = [...this.routineLogs()].sort(
      (a, b) => b.performedOn.localeCompare(a.performedOn) || b.id - a.id,
    )[0];
    if (!last) return days[0].dayNumber;
    const next = days.find((d) => d.dayNumber > last.dayNumber);
    return (next ?? days[0]).dayNumber;
  });

  /** A session of this routine was already logged today: the next day is not for today. */
  readonly trainedToday = computed(() => this.routineLogs().some((l) => l.performedOn === this.today));

  readonly chips = computed((): DayChip[] => {
    const done = this.doneThisWeek();
    const due = this.dueDay();
    return this.groupedByDay().map((day) => ({ day, done: done.has(day.dayNumber), due: day.dayNumber === due }));
  });

  readonly selectedDay = computed((): DayGroup | null => {
    const days = this.groupedByDay();
    const want = this.pickedDay() ?? this.dueDay();
    return days.find((d) => d.dayNumber === want) ?? days[0] ?? null;
  });

  constructor() {
    this.pruneOldTicks();
    this.load();
    this.planner.myWeek().subscribe({ next: (w) => this.week.set(w), error: () => this.week.set(null) });
    this.dashboardService.getClientDashboard().subscribe({
      next: (d) => this.pdfExportEnabled.set(!!d.pdfExportEnabled),
      error: () => this.pdfExportEnabled.set(false),
    });
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      workout: this.workoutService.getMyWorkout(),
      // Without the logs the page still works: no day shows as done and the first one is due.
      logs: this.logService.findMine().pipe(catchError(() => of([] as WorkoutLog[]))),
    }).subscribe({
      next: ({ workout, logs }) => {
        this.clientWorkout.set(workout);
        this.logs.set(logs);
        this.loadTicks();
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        // 404 = no routine assigned yet; anything else is a real error (retry).
        this.clientWorkout.set(null);
        this.loadError.set(err?.status !== 404);
        this.loading.set(false);
      },
    });
  }

  // ── Days ────────────────────────────────────────────────────────────────

  /** Day number the server logs (a routine without days is day 1). */
  logDay(day: DayGroup): number {
    return day.dayNumber || 1;
  }

  pickDay(dayNumber: number): void {
    this.pickedDay.set(dayNumber);
  }

  /** Tabs: arrows / Home / End move to another day (and show it). */
  onChipKey(event: KeyboardEvent, index: number): void {
    const chips = this.chips();
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % chips.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + chips.length) % chips.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = chips.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const day = chips[next].day.dayNumber;
    this.pickDay(day);
    this.focusAfterRender(`day-tab-${day}`);
  }

  chipAria(c: DayChip): string {
    const parts = [`Día ${c.day.dayNumber}`, c.day.dayName];
    if (c.done) parts.push('hecho esta semana');
    if (c.due) parts.push(this.restToday() ? 'el próximo' : this.trainedToday() ? 'el próximo' : 'toca hoy');
    const wd = this.weekdaysOf(c.day.dayNumber);
    if (wd) parts.push('lo haces: ' + wd);
    return parts.join(', ');
  }

  /** Series of the day (the ones that are logged; warm-ups don't count). */
  daySets(day: DayGroup): number {
    return day.exercises.reduce((sum, e) => sum + (e.sets ?? 0), 0);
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

  exKey(day: DayGroup, ex: WorkoutExercise, index: number): string {
    return `${day.dayNumber}-${ex.id ?? 'i' + index}`;
  }

  /** A done exercise is folded into one row unless the client opened it again. */
  isFolded(day: DayGroup, ex: WorkoutExercise, index: number): boolean {
    return this.isDone(day, ex) && !this.expanded().has(this.exKey(day, ex, index));
  }

  unfold(day: DayGroup, ex: WorkoutExercise, index: number): void {
    const key = this.exKey(day, ex, index);
    this.expanded.update((s) => new Set(s).add(key));
    this.focusAfterRender(`done-btn-${key}`);
  }

  chipsOf(ex: WorkoutExercise): { cls: string; text: string }[] {
    return (ex.blocks ?? []).map((b) => ({ cls: blockMeta(b.type).cls, text: blockCodeChip(b) }));
  }

  toggleDone(day: DayGroup, ex: WorkoutExercise, index: number): void {
    if (ex.id == null) return;
    const key = this.exKey(day, ex, index);
    const current = this.done()[day.dayNumber] ?? [];
    const ticking = !current.includes(ex.id);
    const next = ticking ? [...current, ex.id] : current.filter((id) => id !== ex.id);
    this.done.update((d) => ({ ...d, [day.dayNumber]: next }));
    if (ticking) {
      // Ticked: fold it into its row and keep the focus there.
      this.expanded.update((s) => {
        const copy = new Set(s);
        copy.delete(key);
        return copy;
      });
      this.focusAfterRender(`ex-row-${key}`);
    }
    try {
      const storageKey = this.tickKey(day.dayNumber);
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    } catch {
      // Storage blocked (private mode): the ticks just last while the page is open.
    }
  }

  private focusAfterRender(id: string): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus(),
      { injector: this.injector },
    );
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

  onPdf(): void {
    if (!this.pdfExportEnabled()) {
      this.pdfHint.update((v) => !v);
      return;
    }
    this.exportPdf();
  }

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
