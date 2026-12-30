import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  NgZone,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { WorkoutLogService } from '../../../core/services/workout-log.service';
import { NotifyService } from '../../../core/services/notify.service';
import { WorkoutCelebration } from '../../../core/services/workout-celebration.service';
import { WorkoutOutbox, isNetworkError } from '../../../core/services/workout-outbox.service';
import { apiErrorMessage, isoDate } from '../../../shared/utils/download';
import {
  ExerciseProgress,
  LogSetRequest,
  LogTemplate,
  SaveWorkoutLogRequest,
  SetValue,
  TemplateExercise,
  WorkoutDay,
  WorkoutLog,
} from '../../../shared/models/workout-log.model';
import {
  blockCodeChip,
  blockDetails,
  blockLabel,
  blockMeta,
  durationText,
  isWorkBlock,
  setSlots,
} from '../../../shared/utils/blocks';
import { REST_RING, clockText, exerciseIcon, fmtKg, miniRestSecondsOf, restSecondsOf } from './workout-log.utils';
import { TechniqueButton } from '../../../shared/components/technique-button';
import { QueuedVideoUpload, VideoUploadDialog } from '../../../shared/components/video-upload-dialog';
import { VideoUploadQueueService } from '../../../core/services/video-upload-queue.service';
import { ConfirmService } from '../../../core/services/confirm.service';

/** Editable state of one set row. Inputs are kept as raw strings and parsed on validation. */
interface RowForm {
  setNumber: number;
  weight: string;
  reps: string;
  rir: string;
  done: boolean;
}

/** What a set row stands for: "RP 1", "S 2"… (the working blocks expanded in order). */
interface RowSlot {
  /** Short code of its block ("RP"); "Serie" for rows without block. */
  code: string;
  index: number;
  /** For screen readers: "Rest-pause 1". */
  name: string;
  /** Colour classes of its block ('' without block). */
  cls: string;
  /** Target reps of the row ("15" for a rest-pause 5+5+5, "8-10"…). */
  reps: string | null;
  /** Target RIR of its block (RIR, or the final RIR of a rest-pause). */
  rir: number | null;
  /** Rest after the row, in seconds: its block's, else the exercise's; null when none was set. */
  rest: number | null;
  /** Rest between its mini-series (rest-pause, cluster, myo-reps), timed inside the series; else null. */
  miniRest: number | null;
  /** Top Set / Back Off: the trainer's target weight (kg); else null. */
  targetKg?: number | null;
}

/** One line of the blocks summary above the sets ("RP Rest-pause 2 series · 5+5+5 reps…"). */
interface BlockLine {
  cls: string;
  code: string;
  label: string;
  details: string;
  note: string | null;
  /** Warm-ups are a reminder: they are not logged. */
  warmUp: boolean;
}

interface ExerciseForm {
  ex: TemplateExercise;
  rows: RowForm[];
  /** One per row (same length as rows). */
  slots: RowSlot[];
  /** Blocks summary (warm-ups included, marked as not logged). */
  lines: BlockLine[];
  /** Blocks in short chips for the "Siguiente" card ("C 1 × 12", "S 2 × 10-12"). */
  chips: { cls: string; text: string }[];
}

interface RowErrors {
  weight?: string;
  reps?: string;
  rir?: string;
}

type Tab = 'log' | 'history';

/** Rest between series, shown in the dark card after ticking a set. Timed by its end, not by ticks. */
interface RestState {
  /** When it started: an open rest (no time set by the trainer) counts up from here. */
  startedAt: number;
  endsAt: number;
  /** No time set by the trainer: the card counts the time instead of a made-up countdown. */
  open: boolean;
  /** Between the mini-series of a row (the next is the same row), not between series. */
  mini: boolean;
  /** Seconds the rest lasts (+15 s adds to it): the ring is the part left of it. */
  total: number;
  /** "2 min", "1 min 30 s". */
  label: string;
  /** Row that comes next ("S 1"), with its exercise (named in the card when another one is on screen). */
  next: { code: string; index: number; cls: string; name: string; ei: number; exercise: string } | null;
  finished: boolean;
}

/**
 * Unsaved workout kept on the phone (localStorage) while the client fills it in, so leaving or
 * closing the app doesn't lose it. Values by "exerciseId-setNumber". Removed once saved or discarded.
 */
interface WorkoutDraft {
  v: 1;
  dayNumber: number;
  performedOn: string;
  notes: string;
  editingId: number | null;
  rows: Record<string, { weight: string; reps: string; rir: string; done: boolean }>;
  savedAt: number;
  /** When the session started (session clock). Missing in drafts saved before it existed. */
  startedAt?: number;
  /** Exercise on screen (index), to come back to it. Missing in older drafts. */
  current?: number;
}

/** A draft saved this recently is the same session going on: restored without the notice. */
const QUIET_RESTORE_MS = 15 * 60_000;

/** Drafts older than this are ignored (a forgotten half-filled form shouldn't come back weeks later). */
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
/** The finished rest card stays this long ("¡Descanso terminado!") before it goes away. */
const REST_DONE_MS = 6000;
@Component({
  selector: 'app-client-workout-log',
  imports: [MatIconModule, DatePipe, DecimalPipe, RouterLink, TechniqueButton, VideoUploadDialog],
  templateUrl: './client-workout-log.html',
  styleUrl: './client-workout-log.scss',
})
export class ClientWorkoutLog {
  private readonly logService = inject(WorkoutLogService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly celebration = inject(WorkoutCelebration);
  readonly outbox = inject(WorkoutOutbox);
  private readonly auth = inject(AuthService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly zone = inject(NgZone);
  private readonly draftKey = `adrifit_workout_draft_${this.auth.user()?.userId ?? 'anon'}`;

  readonly today = isoDate();
  readonly rirOptions = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly ring = REST_RING;
  readonly canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  private readonly dateProxy = viewChild<ElementRef<HTMLInputElement>>('dateProxy');

  // ── Page state ──────────────────────────────────────────────────────────
  readonly tab = signal<Tab>('log');
  readonly loadingDays = signal(true);
  readonly noRoutine = signal(false);
  readonly daysError = signal<string | null>(null);
  readonly days = signal<WorkoutDay[]>([]);

  // ── Form state ──────────────────────────────────────────────────────────
  readonly performedOn = signal(isoDate());
  readonly selectedDay = signal<number | null>(null);
  readonly template = signal<LogTemplate | null>(null);
  readonly loadingTemplate = signal(false);
  readonly templateError = signal<string | null>(null);
  readonly exercises = signal<ExerciseForm[]>([]);
  readonly notes = signal('');
  readonly attempted = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  /** Existing log that caused a 409 on create (same day already logged). */
  readonly conflictLog = signal<WorkoutLog | null>(null);
  readonly editingId = signal<number | null>(null);
  readonly editingDropped = signal(0);
  /** When the form was recovered from a draft (shows the "recovered" notice). */
  readonly restoredAt = signal<number | null>(null);
  /** Draft waiting to be applied once the day's template has loaded. */
  private pendingDraft: WorkoutDraft | null = null;

  // ── One exercise at a time, session clock and rest ─────────────────────
  /** Index of the exercise on screen. */
  readonly current = signal(0);
  /** Start of the session (clock in the header); null when editing a log or before the day loads. */
  readonly startedAt = signal<number | null>(null);
  /** Ticks every second while a session or a rest is on screen. */
  readonly now = signal(Date.now());
  readonly rest = signal<RestState | null>(null);
  /** Text for screen readers when a rest starts or ends. */
  readonly announce = signal('');
  /** Date field shown under the header (browsers without a date picker to open, or a wrong date). */
  readonly dateOpen = signal(false);
  /** A field of the form has the focus (phones: the rest card steps aside for the keyboard). */
  readonly typing = signal(false);
  private restTimeout: ReturnType<typeof setTimeout> | null = null;
  private touch: { x: number; y: number } | null = null;

  // ── History and records ─────────────────────────────────────────────────
  readonly history = signal<WorkoutLog[]>([]);
  readonly loadingHistory = signal(true);
  readonly historyError = signal<string | null>(null);
  readonly expandedId = signal<number | null>(null);
  readonly deletingId = signal<number | null>(null);
  /** Heaviest set per exercise and session (GET /me/progress): the "Récord" of a row. */
  readonly progress = signal<ExerciseProgress[]>([]);

  /** Logging the sets of a day (step 2): its own header instead of the page title and tabs. */
  readonly inSession = computed(() => this.tab() === 'log' && this.selectedDay() !== null);

  readonly totalRows = computed(() => this.exercises().reduce((n, e) => n + e.rows.length, 0));
  readonly doneRows = computed(() => this.exercises().reduce((n, e) => n + e.rows.filter((r) => r.done).length, 0));

  readonly currentExercise = computed(() => this.exercises()[this.current()] ?? null);

  /** «Grábate»: exercise whose video is being picked (the upload dialog opens over the workout). */
  readonly recordFor = signal<string | null>(null);
  readonly dayExerciseNames = computed(() => [...new Set(this.exercises().map((e) => e.ex.exerciseName))]);
  private readonly videoUploads = inject(VideoUploadQueueService);

  /** The video uploads in the background (VideoUploadQueueService) while the workout stays as it was. */
  onVideoQueued({ upload, picker }: QueuedVideoUpload): void {
    this.videoUploads.enqueue(upload, picker);
    this.recordFor.set(null);
  }
  readonly nextExercise = computed(() => this.exercises()[this.current() + 1] ?? null);
  /** Exercise of the rest card's «Técnica»: the one that comes next (another exercise or the same). */
  readonly restExercise = computed(() => {
    const r = this.rest();
    return r ? this.exercises()[r.next?.ei ?? this.current()] ?? null : null;
  });
  readonly prevExercise = computed(() => (this.current() > 0 ? this.exercises()[this.current() - 1] ?? null : null));
  readonly isLast = computed(() => this.current() >= this.exercises().length - 1);

  /** Errors per [exerciseIndex][rowIndex]. */
  readonly errors = computed<RowErrors[][]>(() =>
    this.exercises().map((e) => e.rows.map((r) => this.validateRow(r))),
  );

  readonly dateError = computed(() => {
    const d = this.performedOn();
    if (!d) return 'Indica la fecha del entreno.';
    if (d > this.today) return 'La fecha no puede ser futura.';
    return null;
  });

  readonly hasErrors = computed(() => this.errors().some((rows) => rows.some((e) => Object.keys(e).length > 0)));

  readonly volumePreview = computed(() => {
    let v = 0;
    for (const e of this.exercises()) {
      for (const r of e.rows) {
        const w = this.num(r.weight);
        const reps = this.num(r.reps);
        if (r.done && w !== null && reps !== null) v += w * reps;
      }
    }
    return v;
  });

  /** "Hoy", "Ayer" or "lun 6 oct": the date part of the header. */
  readonly dateLabel = computed(() => {
    const d = this.performedOn();
    if (!d) return 'Sin fecha';
    if (d === this.today) return 'Hoy';
    const [y, m, day] = d.split('-').map(Number);
    const date = new Date(y, m - 1, day);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (isoDate(yesterday) === d) return 'Ayer';
    const opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
    if (y !== new Date().getFullYear()) opts.year = 'numeric';
    return new Intl.DateTimeFormat('es-ES', opts).format(date).replace(',', '');
  });

  /** Session clock: only for a workout of today that is being logged now (not when editing one). */
  readonly showClock = computed(
    () => this.startedAt() !== null && this.editingId() === null && this.performedOn() === this.today,
  );
  readonly elapsed = computed(() => clockText(this.now() - (this.startedAt() ?? this.now())));

  readonly restLeftMs = computed(() => {
    const r = this.rest();
    return r && !r.open ? Math.max(0, r.endsAt - this.now()) : 0;
  });
  /** Time left; for an open rest, the time rested so far. */
  readonly restClock = computed(() => {
    const r = this.rest();
    return r?.open ? clockText(this.now() - r.startedAt) : clockText(Math.ceil(this.restLeftMs() / 1000) * 1000);
  });
  readonly restOffset = computed(() => {
    const r = this.rest();
    // Open rest: the ring fills once a minute.
    if (r?.open) return this.ring * (1 - ((this.now() - r.startedAt) % 60_000) / 60_000);
    if (!r || r.total <= 0) return this.ring;
    return this.ring * (1 - Math.min(1, this.restLeftMs() / (r.total * 1000)));
  });

  /** Date of the log being edited: its own sets don't count for the previous best. */
  private readonly editingDate = computed(() => {
    const id = this.editingId();
    return id === null ? null : this.history().find((l) => l.id === id)?.performedOn ?? null;
  });

  /** Previous best weight per exercise name (lower case), from the logged sessions. */
  readonly bestKg = computed(() => {
    const skip = this.editingDate();
    const best = new Map<string, number>();
    for (const p of this.progress()) {
      let max = 0;
      for (const pt of p.points) if (pt.date !== skip && pt.maxWeightKg > max) max = pt.maxWeightKg;
      if (max > 0) best.set(p.exerciseName.trim().toLowerCase(), Math.max(max, best.get(p.exerciseName.trim().toLowerCase()) ?? 0));
    }
    return best;
  });

  private readonly requestedDay: number | null;

  constructor() {
    const q = Number(this.route.snapshot.queryParamMap.get('day'));
    this.requestedDay = Number.isInteger(q) && q > 0 ? q : null;
    this.loadDays();
    this.loadHistory();
    this.loadProgress();
    // A workout saved offline reached the server: it joins the history.
    const sentSub = this.outbox.sent.subscribe((log) => {
      this.history.update((h) => this.sortLogs([log, ...h.filter((x) => x.id !== log.id)]));
      this.loadProgress();
    });
    inject(DestroyRef).onDestroy(() => sentSub.unsubscribe());
    // Keep the draft up to date on every change (sets, notes, date).
    effect(() => {
      const day = this.selectedDay();
      const exercises = this.exercises();
      const notes = this.notes();
      const performedOn = this.performedOn();
      const editingId = this.editingId();
      const startedAt = this.startedAt() ?? undefined;
      const current = this.current();
      if (day === null || !this.template() || this.pendingDraft) return;
      const rows: WorkoutDraft['rows'] = {};
      let hasInput = notes.trim() !== '';
      for (const e of exercises) {
        for (const r of e.rows) {
          if (r.weight || r.reps || r.rir || r.done) {
            rows[`${e.ex.exerciseId}-${r.setNumber}`] = { weight: r.weight, reps: r.reps, rir: r.rir, done: r.done };
            hasInput = true;
          }
        }
      }
      if (!hasInput) return;
      this.writeDraft({ v: 1, dayNumber: day, performedOn, notes, editingId, rows, savedAt: Date.now(), startedAt, current });
    });

    // One tick a second, outside Angular's zone (a running interval would keep the app "unstable"); the
    // signals still refresh the view. Back from the lock screen the clocks catch up at once.
    const destroyRef = inject(DestroyRef);
    const tick = () => {
      if (!this.inSession() && !this.rest()) return;
      this.now.set(Date.now());
      this.checkRestEnd();
    };
    this.zone.runOutsideAngular(() => {
      const id = setInterval(tick, 1000);
      const onVisible = () => document.visibilityState === 'visible' && tick();
      document.addEventListener('visibilitychange', onVisible);
      destroyRef.onDestroy(() => {
        clearInterval(id);
        document.removeEventListener('visibilitychange', onVisible);
        if (this.restTimeout) clearTimeout(this.restTimeout);
      });
    });
  }

  // ── Loading ─────────────────────────────────────────────────────────────

  private loadDays(): void {
    this.loadingDays.set(true);
    this.logService.myDays().subscribe({
      next: (days) => {
        this.days.set([...days].sort((a, b) => a.dayNumber - b.dayNumber));
        this.noRoutine.set(days.length === 0);
        this.loadingDays.set(false);
        const draft = this.readDraft();
        if (draft && days.some((d) => d.dayNumber === draft.dayNumber)) {
          this.restoreDraft(draft);
        } else if (this.requestedDay && days.some((d) => d.dayNumber === this.requestedDay)) {
          this.selectDay(this.requestedDay);
        }
      },
      error: (err: HttpErrorResponse) => {
        if (err.status === 404) this.noRoutine.set(true);
        else this.daysError.set(apiErrorMessage(err, 'No se pudieron cargar los días de tu rutina.'));
        this.loadingDays.set(false);
      },
    });
  }

  loadHistory(): void {
    this.loadingHistory.set(true);
    this.historyError.set(null);
    this.logService.findMine().subscribe({
      next: (logs) => {
        this.history.set(this.sortLogs(logs));
        this.loadingHistory.set(false);
      },
      error: (err) => {
        this.historyError.set(apiErrorMessage(err, 'No se pudo cargar el historial.'));
        this.loadingHistory.set(false);
      },
    });
  }

  /** Records are a bonus: if they can't be loaded the form works the same, without the trophy. */
  private loadProgress(): void {
    this.logService.myProgress().subscribe({
      next: (p) => this.progress.set(p),
      error: () => this.progress.set([]),
    });
  }

  private sortLogs(logs: WorkoutLog[]): WorkoutLog[] {
    return [...logs].sort((a, b) =>
      a.performedOn === b.performedOn ? b.id - a.id : b.performedOn.localeCompare(a.performedOn),
    );
  }

  // ── Step 1: day selection ───────────────────────────────────────────────

  selectDay(dayNumber: number, fill?: WorkoutLog): void {
    this.selectedDay.set(dayNumber);
    this.template.set(null);
    this.exercises.set([]);
    this.templateError.set(null);
    this.saveError.set(null);
    this.conflictLog.set(null);
    this.attempted.set(false);
    this.current.set(0);
    this.loadingTemplate.set(true);
    this.logService.myTemplate(dayNumber).subscribe({
      next: (tpl) => {
        this.template.set(tpl);
        const draft = this.pendingDraft;
        if (draft?.editingId != null) this.editingId.set(draft.editingId);
        this.exercises.set(this.withEditedPrevious(tpl.exercises).map((ex) => this.buildExercise(ex)));
        if (fill) this.fillFromLog(fill);
        if (draft) this.applyDraft(draft);
        if (this.editingId() === null) this.startedAt.set(draft?.startedAt ?? this.startedAt() ?? Date.now());
        this.now.set(Date.now());
        // Restored: back on the exercise that was on screen; otherwise the first one with sets to do.
        const firstPending = this.exercises().findIndex((e) => e.rows.some((r) => !r.done));
        const onScreen = draft?.current;
        const resume = onScreen != null && onScreen >= 0 && onScreen < this.exercises().length ? onScreen : firstPending;
        this.current.set(fill || resume < 0 ? 0 : resume);
        this.loadingTemplate.set(false);
        this.scrollTop();
      },
      error: (err) => {
        this.pendingDraft = null;
        this.templateError.set(apiErrorMessage(err, 'No se pudo cargar la plantilla de este día.'));
        this.loadingTemplate.set(false);
      },
    });
  }

  /**
   * "Última vez" while editing a log: the server gives the last log of the day, which may be the one being
   * edited. Use the session of that day before it instead (from the history), matched by exercise.
   */
  private withEditedPrevious(exercises: TemplateExercise[]): TemplateExercise[] {
    const id = this.editingId();
    if (id === null) return exercises;
    const logs = this.history();
    const at = logs.findIndex((l) => l.id === id);
    if (at < 0) return exercises;
    const before = logs.slice(at + 1).find((l) => l.dayNumber === logs[at].dayNumber) ?? null;
    return exercises.map((ex) => {
      const name = ex.exerciseName.trim().toLowerCase();
      const logged = before?.exercises.find((le) => le.exerciseId === ex.exerciseId)
        ?? before?.exercises.find((le) => le.exerciseName.trim().toLowerCase() === name);
      return { ...ex, previous: logged?.sets ?? [] };
    });
  }

  async backToDays(): Promise<void> {
    if ((this.doneRows() > 0 || this.restoredAt() !== null) && !await this.confirmer.ask('¿Descartar los datos introducidos?')) return;
    this.resetForm();
  }

  /** Back arrow of the session header: to the days, or out of the edition. */
  leave(): void {
    if (this.editingId() !== null) this.cancelEdit();
    else this.backToDays();
  }

  /** "Descartar" on the recovered-draft notice. */
  async discardDraft(): Promise<void> {
    if (!await this.confirmer.ask('¿Descartar el entreno sin guardar?')) return;
    this.resetForm();
  }

  private resetForm(): void {
    this.clearDraft();
    this.restoredAt.set(null);
    this.selectedDay.set(null);
    this.template.set(null);
    this.exercises.set([]);
    this.notes.set('');
    this.attempted.set(false);
    this.saveError.set(null);
    this.conflictLog.set(null);
    this.editingId.set(null);
    this.editingDropped.set(0);
    this.performedOn.set(isoDate());
    this.current.set(0);
    this.startedAt.set(null);
    this.dateOpen.set(false);
    this.skipRest();
  }

  // ── Step 2: one exercise at a time ──────────────────────────────────────

  goTo(index: number): void {
    const n = this.exercises().length;
    if (n === 0) return;
    const next = Math.max(0, Math.min(n - 1, index));
    if (next === this.current()) return;
    this.current.set(next);
    this.scrollTop();
    // Screen readers: say which exercise is on screen now.
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#ex-title')?.focus({ preventScroll: true }), {
      injector: this.injector,
    });
  }

  onTouchStart(event: TouchEvent): void {
    const target = event.target as HTMLElement;
    const t = event.touches[0];
    // Not from a field: dragging inside one moves its caret / selects its text.
    this.touch = t && event.touches.length === 1 && !target.closest('input, select, textarea') ? { x: t.clientX, y: t.clientY } : null;
  }

  onTouchEnd(event: TouchEvent): void {
    const start = this.touch;
    this.touch = null;
    const t = event.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    this.goTo(this.current() + (dx < 0 ? 1 : -1));
  }

  onFocusIn(event: FocusEvent): void {
    this.typing.set(!!(event.target as HTMLElement | null)?.closest?.('input, select, textarea'));
  }

  /** Index of the row to do now in an exercise (the first one not done), -1 when all are done. */
  currentRow(e: ExerciseForm): number {
    return e.rows.findIndex((r) => !r.done);
  }

  doneIn(e: ExerciseForm): number {
    return e.rows.filter((r) => r.done).length;
  }

  icon(e: ExerciseForm | null): string {
    return exerciseIcon(e?.ex.muscleGroup);
  }

  setsText(n: number): string {
    return n === 1 ? '1 serie efectiva' : `${n} series efectivas`;
  }

  // ── Rows ────────────────────────────────────────────────────────────────

  /**
   * Rows of an exercise: always its `sets` (what the server accepts), labelled with the working blocks
   * expanded in order (RP 1, RP 2, S 1…). Warm-ups are not logged: they are shown as a reminder.
   */
  private buildExercise(ex: TemplateExercise): ExerciseForm {
    const total = Math.max(1, ex.sets);
    const blocks = ex.blocks ?? [];
    const slots: RowSlot[] = setSlots(blocks, total).map((s, i) => {
      if (!s.block) {
        return {
          code: 'Serie', index: i + 1, name: `Serie ${i + 1}`, cls: '',
          reps: ex.targetReps != null ? String(ex.targetReps) : ex.approxReps || null,
          rir: ex.targetRir, rest: restSecondsOf(null, ex.restSeconds), miniRest: null,
        };
      }
      const meta = blockMeta(s.block.type);
      if (s.segment) {
        // A stretch of a chain: its own RIR, and its own short rest before the next stretch (none set: go
        // straight on); after the last one, the chain's rest as for any series.
        return {
          code: s.code ?? 'Serie', index: s.index, name: `Tramo ${s.index}`, cls: meta.cls, reps: s.reps,
          rir: s.segment.rir ?? null,
          rest: s.lastSegment ? restSecondsOf(s.block, ex.restSeconds) ?? s.segment.restSeconds ?? null : s.segment.restSeconds ?? 0,
          miniRest: null,
        };
      }
      return {
        code: s.code ?? 'Serie', index: s.index, name: `${meta.label} ${s.index}`, cls: meta.cls, reps: s.reps,
        rir: s.block.rir ?? s.block.rirFinal ?? null, rest: restSecondsOf(s.block, ex.restSeconds),
        miniRest: miniRestSecondsOf(s.block), targetKg: s.block.targetWeightKg ?? null,
      };
    });
    return {
      ex,
      rows: Array.from({ length: total }, (_, i) => ({ setNumber: i + 1, weight: '', reps: '', rir: '', done: false })),
      slots,
      lines: blocks.map((b) => {
        const meta = blockMeta(b.type);
        return {
          cls: meta.cls, code: meta.code, label: blockLabel(b), details: blockDetails(b),
          note: b.note?.trim() || null, warmUp: !isWorkBlock(b),
        };
      }),
      chips: blocks.map((b) => ({ cls: blockMeta(b.type).cls, text: blockCodeChip(b) })),
    };
  }

  /** Updates a row; returns true when typing weight and RIR has just marked it as done. */
  patchRow(ei: number, ri: number, patch: Partial<RowForm>): boolean {
    let autoDone = false;
    this.exercises.update((list) =>
      list.map((e, i) =>
        i !== ei
          ? e
          : {
              ...e,
              rows: e.rows.map((r, j) => {
                if (j !== ri) return r;
                const next = { ...r, ...patch };
                // Auto-mark as done once weight and RIR are filled (user can still untick it).
                if (!('done' in patch) && !r.done && next.weight.trim() !== '' && next.rir !== '') {
                  next.done = true;
                  autoDone = true;
                }
                return next;
              }),
            },
      ),
    );
    return autoDone;
  }

  onInput(ei: number, ri: number, field: 'weight' | 'reps', event: Event): void {
    if (this.patchRow(ei, ri, { [field]: (event.target as HTMLInputElement).value })) this.startRest(ei, ri);
  }

  onRir(ei: number, ri: number, event: Event): void {
    if (this.patchRow(ei, ri, { rir: (event.target as HTMLSelectElement).value })) this.startRest(ei, ri);
  }

  /**
   * ✓ of a row. Ticking it takes the grey values for the fields left empty (last time, else the block's
   * target) and starts the rest; without a weight it stays marked in red and the weight field gets focus.
   */
  toggleDone(ei: number, ri: number): void {
    const e = this.exercises()[ei];
    const r = e?.rows[ri];
    if (!r) return;
    if (r.done) {
      this.patchRow(ei, ri, { done: false });
      return;
    }
    const fill = this.prefill(e, ri);
    const weight = r.weight.trim() !== '' ? r.weight : fill.weight;
    this.patchRow(ei, ri, {
      done: true,
      weight,
      reps: r.reps.trim() !== '' ? r.reps : fill.reps,
      rir: r.rir !== '' ? r.rir : fill.rir,
    });
    const err = this.errors()[ei]?.[ri] ?? {};
    if (weight.trim() === '' || err.weight) {
      this.host.nativeElement.querySelector<HTMLInputElement>(`#w-${ei}-${ri}`)?.focus();
      return;
    }
    if (!err.rir && !err.reps) this.startRest(ei, ri);
  }

  /** Values for the empty fields of a row: those of the last session, else the block's target. */
  private prefill(e: ExerciseForm, ri: number): { weight: string; reps: string; rir: string } {
    const prev = this.previousFor(e.ex, e.rows[ri].setNumber);
    const slot = e.slots[ri];
    const targetReps = slot.reps && /^\d{1,3}$/.test(slot.reps.trim()) ? slot.reps.trim() : '';
    return {
      weight: prev ? fmtKg(prev.weightKg) : slot.targetKg != null ? fmtKg(slot.targetKg) : '',
      reps: prev?.reps != null ? String(prev.reps) : targetReps,
      rir: prev ? String(prev.rir) : slot.rir != null ? String(slot.rir) : '',
    };
  }

  /**
   * Grey hint of the weight field ("62,5"): what the client lifted last time, so the weight they logged
   * stays from one session to the next. The trainer's target weight (Top Set / Back Off) only until there
   * is a previous session; it is still shown in the exercise's prescription above the table.
   */
  weightHint(e: ExerciseForm, ri: number): string {
    if (e.rows[ri].done) return '';
    const prev = this.previousFor(e.ex, e.rows[ri].setNumber);
    if (prev) return fmtKg(prev.weightKg);
    const target = e.slots[ri]?.targetKg;
    return target != null ? fmtKg(target) : '–';
  }

  repsHint(e: ExerciseForm, ri: number): string {
    if (e.rows[ri].done) return '';
    const prev = this.previousFor(e.ex, e.rows[ri].setNumber);
    return prev?.reps != null ? String(prev.reps) : e.slots[ri].reps ?? '–';
  }

  rirHint(e: ExerciseForm, ri: number): string {
    if (e.rows[ri].done) return '–';
    const prev = this.previousFor(e.ex, e.rows[ri].setNumber);
    return prev ? String(prev.rir) : e.slots[ri].rir != null ? String(e.slots[ri].rir) : '–';
  }

  /** The row's weight beats the heaviest set logged before for this exercise. */
  isRecord(e: ExerciseForm, r: RowForm): boolean {
    const w = this.num(r.weight);
    const best = this.bestKg().get(e.ex.exerciseName.trim().toLowerCase());
    return w !== null && best !== undefined && w > best;
  }

  onNotes(event: Event): void {
    this.notes.set((event.target as HTMLTextAreaElement).value);
  }

  onDate(event: Event): void {
    this.performedOn.set((event.target as HTMLInputElement).value);
  }

  /**
   * The date in the header opens the browser's date picker. On touch screens the (invisible) date field
   * itself is under the finger; elsewhere showPicker(), or the date field under the header if the
   * browser can't open it.
   */
  openDatePicker(): void {
    const input = this.dateProxy()?.nativeElement;
    try {
      if (input && typeof input.showPicker === 'function') {
        input.showPicker();
        return;
      }
    } catch {
      // Not allowed here: the field below does the same.
    }
    this.dateOpen.set(true);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLInputElement>('#performedOn2')?.focus(), {
      injector: this.injector,
    });
  }

  previousFor(ex: TemplateExercise, setNumber: number): SetValue | undefined {
    return ex.previous?.find((p) => p.setNumber === setNumber);
  }

  fmt(n: number): string {
    return fmtKg(n);
  }

  copyPrevious(ei: number): void {
    this.exercises.update((list) =>
      list.map((e, i) => {
        if (i !== ei) return e;
        return {
          ...e,
          rows: e.rows.map((r) => {
            const p = this.previousFor(e.ex, r.setNumber);
            if (!p) return r;
            return {
              ...r,
              weight: fmtKg(p.weightKg),
              reps: p.reps != null ? String(p.reps) : '',
              rir: String(p.rir),
              done: true,
            };
          }),
        };
      }),
    );
  }

  targetText(ex: TemplateExercise): string {
    const reps = ex.targetReps != null ? String(ex.targetReps) : ex.approxReps || '—';
    return `${ex.sets} × ${reps}`;
  }

  restText(seconds: number | null): string {
    return seconds == null ? '' : durationText(seconds);
  }

  private validateRow(r: RowForm): RowErrors {
    const e: RowErrors = {};
    const w = this.num(r.weight);
    const reps = this.num(r.reps);
    if (r.weight.trim() !== '' && (w === null || w < 0 || w > 1000)) e.weight = 'Peso entre 0 y 1000 kg';
    if (r.reps.trim() !== '' && (reps === null || reps < 0 || reps > 200 || !Number.isInteger(reps)))
      e.reps = 'Reps: entero entre 0 y 200';
    if (r.rir !== '') {
      const rir = Number(r.rir);
      if (!Number.isInteger(rir) || rir < 0 || rir > 10) e.rir = 'RIR entre 0 y 10';
    }
    if (r.done) {
      if (r.weight.trim() === '') e.weight = 'Indica el peso (0 si es sin carga)';
      if (r.rir === '') e.rir = 'Indica el RIR';
    }
    return e;
  }

  private num(v: string): number | null {
    if (v == null || String(v).trim() === '') return null;
    const n = Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  // ── Rest timer ──────────────────────────────────────────────────────────

  /** Starts the rest of the row just done (its block's time) and points at the next row to do. */
  private startRest(ei: number, ri: number): void {
    const list = this.exercises();
    const slot = list[ei]?.slots[ri];
    if (!slot) return;
    const next = this.nextPending(ei, ri);
    if (!next || slot.rest === 0) {
      // Last set of the day (or a block with a rest of 0): nothing to wait for.
      this.skipRest();
      if (!next) this.announce.set('Todas las series hechas. Guarda el entreno.');
      return;
    }
    const ns = list[next.ei].slots[next.ri];
    const nextRef = { code: ns.code, index: ns.index, cls: ns.cls, name: ns.name, ei: next.ei, exercise: list[next.ei].ex.exerciseName };
    const after = `Después: ${ns.name}${next.ei !== ei ? ' de ' + list[next.ei].ex.exerciseName : ''}.`;
    const now = Date.now();
    this.clearRestTimeout();
    this.now.set(now);
    if (slot.rest == null) {
      // The trainer set no rest: count it instead of making one up.
      this.rest.set({ startedAt: now, endsAt: now, open: true, mini: false, total: 0, label: '', next: nextRef, finished: false });
      this.announce.set(`Descanso sin tiempo fijado. ${after}`);
      return;
    }
    this.rest.set({
      startedAt: now,
      endsAt: now + slot.rest * 1000,
      open: false,
      mini: false,
      total: slot.rest,
      label: durationText(slot.rest),
      next: nextRef,
      finished: false,
    });
    this.announce.set(`Descanso de ${durationText(slot.rest)}. ${after}`);
  }

  /** Rest between the mini-series of a row (rest-pause 5+5+5 with 15 s): the next is the same row. */
  startMiniRest(ei: number, ri: number): void {
    const e = this.exercises()[ei];
    const slot = e?.slots[ri];
    if (!slot?.miniRest) return;
    const now = Date.now();
    this.clearRestTimeout();
    this.now.set(now);
    this.rest.set({
      startedAt: now,
      endsAt: now + slot.miniRest * 1000,
      open: false,
      mini: true,
      total: slot.miniRest,
      label: durationText(slot.miniRest),
      next: { code: slot.code, index: slot.index, cls: slot.cls, name: slot.name, ei, exercise: e.ex.exerciseName },
      finished: false,
    });
    this.announce.set(`Descanso entre mini-series de ${durationText(slot.miniRest)}. Sigue con ${slot.name}.`);
  }

  /** Next row not done: later in the same exercise, then in the next exercises, then from the start. */
  private nextPending(ei: number, ri: number): { ei: number; ri: number } | null {
    const list = this.exercises();
    const order: { ei: number; ri: number }[] = [];
    for (let i = 0; i < list.length; i++) {
      const e = (ei + i) % list.length;
      list[e].rows.forEach((_, r) => {
        if (i === 0 && r <= ri) return;
        order.push({ ei: e, ri: r });
      });
    }
    list[ei].rows.forEach((_, r) => {
      if (r < ri) order.push({ ei, ri: r });
    });
    return order.find((p) => !list[p.ei].rows[p.ri].done) ?? null;
  }

  addRest(seconds: number): void {
    const r = this.rest();
    if (!r || r.open) return;
    this.clearRestTimeout();
    const now = Date.now();
    this.now.set(now);
    this.rest.set(
      r.finished
        ? { ...r, endsAt: now + seconds * 1000, total: seconds, finished: false }
        : { ...r, endsAt: r.endsAt + seconds * 1000, total: r.total + seconds },
    );
  }

  skipRest(): void {
    this.clearRestTimeout();
    this.rest.set(null);
  }

  private checkRestEnd(): void {
    const r = this.rest();
    if (!r || r.open || r.finished || Date.now() < r.endsAt) return;
    this.rest.set({ ...r, finished: true });
    this.announce.set('Descanso terminado.');
    try {
      if (this.canVibrate && document.visibilityState === 'visible') navigator.vibrate([250, 120, 250]);
    } catch {
      // Vibration blocked: the card still says the rest is over.
    }
    this.clearRestTimeout();
    this.restTimeout = setTimeout(() => {
      if (this.rest()?.finished) this.rest.set(null);
    }, REST_DONE_MS);
  }

  private clearRestTimeout(): void {
    if (this.restTimeout) clearTimeout(this.restTimeout);
    this.restTimeout = null;
  }

  // ── Save ────────────────────────────────────────────────────────────────

  save(): void {
    if (this.saving()) return;
    this.attempted.set(true);
    this.saveError.set(null);
    this.conflictLog.set(null);
    const day = this.selectedDay();
    if (day === null) return;
    if (this.dateError()) {
      this.saveError.set(this.dateError());
      this.dateOpen.set(true);
      this.scrollTop();
      return;
    }
    if (this.hasErrors()) {
      this.saveError.set('Revisa las series marcadas en rojo.');
      const first = this.errors().findIndex((rows) => rows.some((e) => Object.keys(e).length > 0));
      if (first >= 0 && first !== this.current()) this.goTo(first);
      else this.scrollTop();
      return;
    }
    const sets: LogSetRequest[] = [];
    for (const e of this.exercises()) {
      for (const r of e.rows) {
        if (!r.done) continue;
        sets.push({
          exerciseId: e.ex.exerciseId,
          setNumber: r.setNumber,
          weightKg: this.num(r.weight)!,
          reps: this.num(r.reps),
          rir: Number(r.rir),
        });
      }
    }
    if (sets.length === 0) {
      this.saveError.set('Marca como hecha al menos una serie (con peso y RIR).');
      this.scrollTop();
      return;
    }
    const request: SaveWorkoutLogRequest = {
      performedOn: this.performedOn(),
      dayNumber: day,
      notes: this.notes().trim() || null,
      sets,
    };
    const editing = this.editingId();
    // No signal at the gym: keep it on the phone, the outbox sends it when the connection is back.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.queueOffline(request, editing);
      return;
    }
    this.saving.set(true);
    const call = editing ? this.logService.update(editing, request) : this.logService.create(request);
    call.subscribe({
      next: (log) => {
        this.saving.set(false);
        // A new session of this week: back to the panel, which celebrates it with the week's count.
        if (!editing && log.performedOn >= this.weekStart()) {
          this.resetForm();
          this.celebration.mark();
          void this.router.navigate(['/client/dashboard']);
          return;
        }
        this.notify.success(editing ? 'Entreno actualizado' : '¡Entreno registrado!');
        this.history.update((h) => this.sortLogs([log, ...h.filter((x) => x.id !== log.id)]));
        this.resetForm();
        this.loadProgress();
        this.expandedId.set(log.id);
        this.tab.set('history');
        this.scrollTop();
      },
      error: (err: HttpErrorResponse) => {
        this.saving.set(false);
        if (isNetworkError(err)) {
          this.queueOffline(request, editing);
          return;
        }
        const msg = apiErrorMessage(err, 'No se pudo guardar el entreno.');
        this.saveError.set(msg);
        if (err.status === 409 && !editing) {
          const existing = this.history().find(
            (l) => l.performedOn === request.performedOn && l.dayNumber === request.dayNumber,
          ) ?? this.history().find((l) => l.performedOn === request.performedOn);
          this.conflictLog.set(existing ?? null);
        }
        this.notify.error(msg);
        this.scrollTop();
      },
    });
  }

  async discardPending(id: string): Promise<void> {
    if (!await this.confirmer.ask('¿Descartar este entreno guardado en el móvil? No se enviará.')) return;
    this.outbox.discard(id);
  }

  private queueOffline(request: SaveWorkoutLogRequest, editing: number | null): void {
    this.outbox.add(request, editing, this.template()?.dayName ?? '');
    this.notify.success('Sin conexión: el entreno queda guardado en el móvil y se enviará solo al volver la conexión.');
    this.resetForm();
    this.tab.set('history');
    this.scrollTop();
  }

  /** Monday of the current week (local time), as yyyy-mm-dd. */
  private weekStart(): string {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return isoDate(d);
  }

  // ── History actions ─────────────────────────────────────────────────────

  toggleExpand(id: number): void {
    this.expandedId.update((cur) => (cur === id ? null : id));
  }

  /** "RP 1" of a logged set, with the colour of its block (sets logged before blocks were stored: none). */
  setTag(s: SetValue): { cls: string; text: string } | null {
    if (!s.blockType || s.blockIndex == null) return null;
    const meta = blockMeta(s.blockType);
    return { cls: meta.cls, text: `${meta.code} ${s.blockIndex}` };
  }

  async edit(log: WorkoutLog): Promise<void> {
    if (this.doneRows() > 0 && this.editingId() !== log.id && !await this.confirmer.ask('Tienes datos sin guardar. ¿Descartarlos?')) return;
    this.resetForm();
    this.editingId.set(log.id);
    this.performedOn.set(log.performedOn);
    this.notes.set(log.notes ?? '');
    this.tab.set('log');
    this.selectDay(log.dayNumber, log);
  }

  cancelEdit(): void {
    this.resetForm();
  }

  private fillFromLog(log: WorkoutLog): void {
    let dropped = 0;
    const byExercise = new Map<number, SetValue[]>();
    for (const le of log.exercises) {
      if (le.exerciseId == null) {
        dropped += le.sets.length;
        continue;
      }
      byExercise.set(le.exerciseId, le.sets);
    }
    const used = new Set<string>();
    this.exercises.update((list) =>
      list.map((e) => {
        const logged = byExercise.get(e.ex.exerciseId) ?? [];
        return {
          ...e,
          rows: e.rows.map((r) => {
            const s = logged.find((x) => x.setNumber === r.setNumber);
            if (!s) return r;
            used.add(`${e.ex.exerciseId}-${s.setNumber}`);
            return {
              ...r,
              weight: fmtKg(s.weightKg),
              reps: s.reps != null ? String(s.reps) : '',
              rir: String(s.rir),
              done: true,
            };
          }),
        };
      }),
    );
    for (const [id, sets] of byExercise) {
      dropped += sets.filter((s) => !used.has(`${id}-${s.setNumber}`)).length;
    }
    this.editingDropped.set(dropped);
    this.notes.set(log.notes ?? '');
    this.performedOn.set(log.performedOn);
  }

  openConflict(): void {
    const log = this.conflictLog();
    if (!log) return;
    this.editingId.set(null);
    this.exercises.set([]);
    this.edit(log);
  }

  async remove(log: WorkoutLog): Promise<void> {
    if (!await this.confirmer.ask(`¿Eliminar el entreno del ${this.fmtDate(log.performedOn)} (${log.dayName})?`)) return;
    this.deletingId.set(log.id);
    this.logService.delete(log.id).subscribe({
      next: () => {
        this.deletingId.set(null);
        this.history.update((h) => h.filter((x) => x.id !== log.id));
        if (this.editingId() === log.id) this.resetForm();
        this.loadProgress();
        this.notify.success('Entreno eliminado');
      },
      error: (err) => {
        this.deletingId.set(null);
        this.notify.error(err, 'No se pudo eliminar el entreno.');
      },
    });
  }

  // ── Draft (unsaved workout kept on the phone) ───────────────────────────

  private restoreDraft(draft: WorkoutDraft): void {
    this.tab.set('log');
    this.pendingDraft = draft;
    this.selectDay(draft.dayNumber);
  }

  private applyDraft(draft: WorkoutDraft): void {
    this.pendingDraft = null;
    this.exercises.update((list) =>
      list.map((e) => ({
        ...e,
        rows: e.rows.map((r) => {
          const saved = draft.rows[`${e.ex.exerciseId}-${r.setNumber}`];
          return saved ? { ...r, ...saved } : r;
        }),
      })),
    );
    this.notes.set(draft.notes ?? '');
    this.performedOn.set(draft.performedOn || isoDate());
    this.editingId.set(draft.editingId ?? null);
    // Just came back from another screen (e.g. sending a technique video): it simply goes on, with no
    // "recovered" notice that would make it look as if it had been lost.
    this.restoredAt.set(Date.now() - draft.savedAt < QUIET_RESTORE_MS ? null : draft.savedAt);
  }

  restoredText(): string {
    const at = this.restoredAt();
    if (at === null) return '';
    const min = Math.round((Date.now() - at) / 60000);
    if (min < 1) return 'hace un momento';
    if (min < 60) return `hace ${min} min`;
    const h = Math.round(min / 60);
    if (h < 24) return `hace ${h} h`;
    const d = new Date(at);
    return `del ${d.getDate()}/${d.getMonth() + 1} a las ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  private readDraft(): WorkoutDraft | null {
    try {
      const raw = localStorage.getItem(this.draftKey);
      if (!raw) return null;
      const d = JSON.parse(raw) as WorkoutDraft;
      if (d?.v !== 1 || typeof d.dayNumber !== 'number' || !d.rows || Date.now() - d.savedAt > DRAFT_MAX_AGE_MS) {
        localStorage.removeItem(this.draftKey);
        return null;
      }
      if (typeof d.startedAt !== 'number' || d.startedAt > Date.now()) delete d.startedAt;
      return d;
    } catch {
      return null;
    }
  }

  private writeDraft(draft: WorkoutDraft): void {
    try {
      localStorage.setItem(this.draftKey, JSON.stringify(draft));
    } catch {
      // Storage full or blocked (private mode): the form still works, just without a draft.
    }
  }

  private clearDraft(): void {
    try {
      localStorage.removeItem(this.draftKey);
    } catch {
      // ignore
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private fmtDate(iso: string): string {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  /** The private area scrolls inside the layout's .main, not the window. */
  private scrollTop(): void {
    const main = this.host.nativeElement.closest('.main');
    if (main) main.scrollTo({ top: 0, behavior: 'smooth' });
    else if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
