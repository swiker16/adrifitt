import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { TaskService } from '../../../core/services/task.service';
import { ClientService } from '../../../core/services/client.service';
import { NotifyService } from '../../../core/services/notify.service';
import {
  dailyJobErrors,
  ReviewScheduleItem,
  SaveTaskRequest,
  TASK_PRIORITY_LABEL,
  TASK_TYPE_LABEL,
  TaskPriority,
  TaskType,
  TrainerTask,
} from '../../../shared/models/task.model';
import { Client } from '../../../shared/models/client.model';
import { isoDay } from '../dashboard/today-inbox';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import {
  CalDay,
  CalEntry,
  addDays,
  byDueDate,
  dayMonth,
  dueLabel,
  lastRunLabel,
  mondayOf,
  parseQuickTask,
  reviewWeek,
  reviewsThisWeek,
  weekRangeLabel,
} from './trainer-tasks.utils';
import { ConfirmService } from '../../../core/services/confirm.service';

type TaskFilter = 'PENDING' | 'DONE' | 'ALL';

interface TaskForm {
  title: string;
  description: string;
  clientId: number | null;
  type: TaskType;
  priority: TaskPriority;
  dueDate: string;
}

/** A day shows this many clients; with more, 3 and "+N más". */
const DAY_LIMIT = 4;
/** A task just completed (or reopened) stays this long with "Deshacer" before leaving the filter. */
const UNDO_MS = 5000;

/**
 * "Revisiones y tareas" (mockup 23): the weekly review calendar (overdue column + 7 days, spread in
 * the front from one schedule request) and the trainer's tasks with the one-line quick add.
 */
@Component({
  selector: 'app-trainer-tasks',
  imports: [RouterLink, FormsModule, MatIconModule, LibraryMenu],
  templateUrl: './trainer-tasks.html',
  styleUrl: './trainer-tasks.scss',
})
export class TrainerTasks {
  private readonly taskService = inject(TaskService);
  private readonly confirmer = inject(ConfirmService);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  readonly typeLabel = TASK_TYPE_LABEL;
  readonly priorityLabel = TASK_PRIORITY_LABEL;
  readonly types = Object.keys(TASK_TYPE_LABEL) as TaskType[];
  readonly priorities = Object.keys(TASK_PRIORITY_LABEL) as TaskPriority[];
  readonly dayLimit = DAY_LIMIT;
  readonly filters: { key: TaskFilter; label: string }[] = [
    { key: 'PENDING', label: 'Pendientes' },
    { key: 'DONE', label: 'Hechas' },
    { key: 'ALL', label: 'Todas' },
  ];
  readonly headActions: MenuAction[] = [
    { key: 'run', label: 'Recalcular ahora', icon: 'autorenew', hint: 'Renovaciones, avisos y tareas de revisión' },
  ];

  readonly today = isoDay(new Date());

  // ── Review calendar ──
  readonly schedule = signal<ReviewScheduleItem[]>([]);
  readonly scheduleLoading = signal(true);
  readonly scheduleError = signal(false);
  readonly weekOffset = signal(0);
  readonly monday = computed(() => addDays(mondayOf(this.today), 7 * this.weekOffset()));
  readonly weekLabel = computed(() => weekRangeLabel(this.monday()));
  readonly week = computed(() => reviewWeek(this.schedule(), this.monday(), this.today));
  readonly overdueCount = computed(() => this.week().overdue.length);
  readonly thisWeekCount = computed(() => reviewsThisWeek(this.schedule(), this.today));
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly helpOpen = signal(false);

  // ── Daily job ──
  readonly lastRun = signal<string | null>(null);
  readonly lastRunHint = signal('Las revisiones y las tareas automáticas se recalculan cada día.');
  readonly runningJobs = signal(false);

  // ── Tasks ──
  readonly tasks = signal<TrainerTask[]>([]);
  readonly tasksLoading = signal(true);
  readonly tasksError = signal(false);
  readonly filter = signal<TaskFilter>('PENDING');
  readonly pendingCount = signal<number | null>(null);
  readonly busy = signal<ReadonlySet<number>>(new Set());
  /** Tasks just completed or reopened: they keep "Deshacer" for a few seconds. */
  readonly recent = signal<ReadonlySet<number>>(new Set());
  readonly justAdded = signal<number | null>(null);
  readonly live = signal('');
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();

  readonly clients = signal<Client[]>([]);

  // ── Quick add ──
  readonly quickText = signal('');
  readonly quick = computed(() => parseQuickTask(this.quickText(), this.clients(), this.today));
  readonly quickSaving = signal(false);
  readonly quickTried = signal(false);
  private readonly quickInput = viewChild<ElementRef<HTMLInputElement>>('quickInput');

  // ── Modal (new with every field, and edit) ──
  readonly modalOpen = signal(false);
  readonly editing = signal<TrainerTask | null>(null);
  readonly saving = signal(false);
  readonly submitted = signal(false);
  form: TaskForm = this.emptyForm();
  private modalReturn: HTMLElement | null = null;

  constructor() {
    this.loadSchedule();
    this.loadTasks();
    this.loadLastRun();
    this.clientService.findAll().subscribe({
      next: (c) => this.clients.set([...c].sort((a, b) => a.firstName.localeCompare(b.firstName, 'es'))),
      error: () => this.clients.set([]),
    });
    inject(DestroyRef).onDestroy(() => this.timers.forEach((t) => clearTimeout(t)));
  }

  // ── Calendar ──

  loadSchedule(): void {
    this.scheduleLoading.set(true);
    this.scheduleError.set(false);
    this.taskService.reviewSchedule().subscribe({
      next: (s) => {
        this.schedule.set(s);
        this.scheduleLoading.set(false);
      },
      error: () => {
        this.scheduleError.set(true);
        this.scheduleLoading.set(false);
      },
    });
  }

  moveWeek(delta: number): void {
    this.weekOffset.update((w) => (delta === 0 ? 0 : w + delta));
    this.expanded.set(new Set());
  }

  /** Up to 4 clients; with more, 3 and "+N más" (until it is opened). */
  visible(key: string, entries: CalEntry[]): CalEntry[] {
    return entries.length > DAY_LIMIT && !this.expanded().has(key) ? entries.slice(0, DAY_LIMIT - 1) : entries;
  }

  expand(key: string): void {
    this.expanded.update((s) => new Set(s).add(key));
  }

  dayAria(day: CalDay): string {
    const n = day.entries.length;
    const when = `${day.weekday} ${day.day}${day.today ? ', hoy' : ''}`;
    return n === 0 ? `${when}: sin revisiones` : `${when}: ${n} ${n === 1 ? 'revisión' : 'revisiones'}`;
  }

  // ── Daily job ──

  private loadLastRun(): void {
    this.taskService.lastDailyRun().subscribe({
      next: (r) => {
        const at = r.finishedAt ?? r.startedAt;
        this.lastRun.set(at ? lastRunLabel(at) : null);
        if (r.scheduledTime) {
          this.lastRunHint.set(`Las revisiones y las tareas automáticas se recalculan cada día a las ${r.scheduledTime}.`);
        }
      },
      // Older servers do not have it: the text is left out and "Recalcular ahora" stays in the menu.
      error: () => this.lastRun.set(null),
    });
  }

  onHeadAction(key: string): void {
    if (key === 'run') this.runDailyJobs();
  }

  runDailyJobs(): void {
    if (this.runningJobs()) return;
    this.runningJobs.set(true);
    this.taskService.runDailyJobs().subscribe({
      next: (r) => {
        this.runningJobs.set(false);
        this.lastRun.set(lastRunLabel(new Date().toISOString()));
        this.notify.success(
          `Recalculado: ${r.subscriptionsProcessed} suscripciones procesadas, ${r.reviewTasksCreated} tareas de revisión creadas.`,
        );
        const failed = dailyJobErrors(r);
        if (failed) this.notify.error(failed);
        this.loadSchedule();
        this.loadTasks();
      },
      error: (err) => {
        this.runningJobs.set(false);
        this.notify.error(err, 'No se pudieron ejecutar las tareas diarias.');
      },
    });
  }

  // ── Tasks ──

  setFilter(f: TaskFilter): void {
    if (this.filter() === f) return;
    this.filter.set(f);
    this.loadTasks();
  }

  loadTasks(): void {
    this.clearRecent();
    this.tasksLoading.set(true);
    this.tasksError.set(false);
    const f = this.filter();
    this.taskService.findAll({ status: f === 'ALL' ? null : f }).subscribe({
      next: (t) => {
        this.tasks.set([...t].sort(byDueDate));
        this.tasksLoading.set(false);
        if (f !== 'DONE') this.pendingCount.set(t.filter((x) => x.status === 'PENDING').length);
      },
      error: () => {
        this.tasksError.set(true);
        this.tasksLoading.set(false);
      },
    });
    if (f === 'DONE') {
      this.taskService.findAll({ status: 'PENDING' }).subscribe({
        next: (t) => this.pendingCount.set(t.length),
        error: () => this.pendingCount.set(null),
      });
    }
  }

  isBusy(id: number): boolean {
    return this.busy().has(id);
  }

  due(t: TrainerTask): string {
    return dueLabel(t, this.today);
  }

  doneOn(t: TrainerTask): string {
    return t.completedAt ? `Hecha el ${dayMonth(isoDay(new Date(t.completedAt)), this.today)}` : 'Hecha';
  }

  /** Completes or reopens; the row stays with "Deshacer" for a few seconds before leaving the filter. */
  toggle(task: TrainerTask): void {
    this.change(task, task.status !== 'DONE', true);
  }

  undo(task: TrainerTask): void {
    this.forget(task.id);
    this.change(task, task.status !== 'DONE', false);
  }

  private change(task: TrainerTask, complete: boolean, withUndo: boolean): void {
    if (this.isBusy(task.id)) return;
    this.busy.update((s) => new Set(s).add(task.id));
    const req = complete ? this.taskService.complete(task.id) : this.taskService.reopen(task.id);
    req.subscribe({
      next: (updated) => {
        this.busy.update((s) => without(s, task.id));
        this.tasks.update((list) => list.map((t) => (t.id === updated.id ? updated : t)));
        this.pendingCount.update((n) => (n == null ? n : Math.max(0, n + (complete ? -1 : 1))));
        if (withUndo) {
          this.recent.update((s) => new Set(s).add(updated.id));
          this.timers.set(updated.id, setTimeout(() => this.settle(updated.id), UNDO_MS));
          this.live.set(complete ? `«${updated.title}» completada. Puedes deshacerlo.` : `«${updated.title}» reabierta. Puedes deshacerlo.`);
        } else {
          this.live.set(complete ? `«${updated.title}» completada.` : `«${updated.title}» vuelve a pendientes.`);
        }
      },
      error: (err) => {
        this.busy.update((s) => without(s, task.id));
        this.notify.error(err, 'No se pudo actualizar la tarea.');
      },
    });
  }

  /** End of the "Deshacer" time: the row leaves the filter if it no longer belongs there. */
  private settle(id: number): void {
    this.forget(id);
    const f = this.filter();
    if (f === 'ALL') return;
    this.tasks.update((list) => list.filter((t) => t.id !== id || t.status === f));
  }

  private forget(id: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.recent.update((s) => without(s, id));
  }

  private clearRecent(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.recent.set(new Set());
  }

  private readonly actionsWithClient: MenuAction[] = [
    { key: 'edit', label: 'Editar', icon: 'edit' },
    { key: 'client', label: 'Ver cliente', icon: 'person' },
    { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true },
  ];
  private readonly actionsAlone: MenuAction[] = this.actionsWithClient.filter((a) => a.key !== 'client');

  taskActions(t: TrainerTask): MenuAction[] {
    return t.clientId ? this.actionsWithClient : this.actionsAlone;
  }

  onTaskAction(t: TrainerTask, key: string): void {
    if (key === 'edit') this.openEdit(t);
    else if (key === 'delete') this.remove(t);
    else if (key === 'client' && t.clientId) void this.router.navigate(['/trainer/clients', t.clientId]);
  }

  async remove(task: TrainerTask): Promise<void> {
    if (!await this.confirmer.ask(`¿Eliminar la tarea "${task.title}"?`)) return;
    this.taskService.delete(task.id).subscribe({
      next: () => {
        this.forget(task.id);
        this.tasks.update((list) => list.filter((t) => t.id !== task.id));
        if (task.status === 'PENDING') this.pendingCount.update((n) => (n == null ? n : Math.max(0, n - 1)));
        this.notify.success('Tarea eliminada.');
      },
      error: (err) => this.notify.error(err, 'No se pudo eliminar la tarea.'),
    });
  }

  // ── Quick add ──

  quickCreate(): void {
    this.quickTried.set(true);
    const q = this.quick();
    if (!q.title || this.quickSaving()) return;
    const request: SaveTaskRequest = { title: q.title, clientId: q.clientId, type: q.type, priority: q.priority, dueDate: q.dueDate };
    this.quickSaving.set(true);
    this.taskService.create(request).subscribe({
      next: (created) => {
        this.quickSaving.set(false);
        this.quickTried.set(false);
        this.quickText.set('');
        this.added(created);
        this.live.set(`Tarea creada: «${created.title}».`);
        this.quickInput()?.nativeElement.focus();
      },
      error: (err) => {
        this.quickSaving.set(false);
        this.notify.error(err, 'No se pudo crear la tarea.');
      },
    });
  }

  quickClear(): void {
    this.quickText.set('');
    this.quickTried.set(false);
  }

  private added(created: TrainerTask): void {
    this.pendingCount.update((n) => (n == null ? n : n + 1));
    if (this.filter() === 'DONE') return;
    this.tasks.update((list) => [...list, created].sort(byDueDate));
    this.justAdded.set(created.id);
    setTimeout(() => this.justAdded.update((id) => (id === created.id ? null : id)), 1600);
  }

  // ── Modal ──

  openNew(): void {
    this.modalReturn = document.activeElement as HTMLElement | null;
    this.editing.set(null);
    const q = this.quickText().trim() ? this.quick() : null;
    this.form = q
      ? { title: q.title, description: '', clientId: q.clientId, type: q.type, priority: q.priority, dueDate: q.dueDate ?? '' }
      : this.emptyForm();
    this.submitted.set(false);
    this.modalOpen.set(true);
    setTimeout(() => document.getElementById('t-title')?.focus());
  }

  openEdit(task: TrainerTask): void {
    this.modalReturn = document.activeElement as HTMLElement | null;
    this.editing.set(task);
    this.form = {
      title: task.title,
      description: task.description ?? '',
      clientId: task.clientId,
      type: task.type,
      priority: task.priority,
      dueDate: task.dueDate ?? '',
    };
    this.submitted.set(false);
    this.modalOpen.set(true);
    setTimeout(() => document.getElementById('t-title')?.focus());
  }

  closeModal(): void {
    if (this.saving()) return;
    this.modalOpen.set(false);
    this.modalReturn?.focus?.();
  }

  save(): void {
    this.submitted.set(true);
    const title = this.form.title.trim();
    if (!title) return;
    const request: SaveTaskRequest = {
      title,
      description: this.form.description.trim() || null,
      clientId: this.form.clientId || null,
      type: this.form.type,
      priority: this.form.priority,
      dueDate: this.form.dueDate || null,
    };
    const editing = this.editing();
    this.saving.set(true);
    const req = editing ? this.taskService.update(editing.id, request) : this.taskService.create(request);
    req.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.modalOpen.set(false);
        this.notify.success(editing ? 'Tarea actualizada.' : 'Tarea creada.');
        if (editing) {
          this.tasks.update((list) => list.map((t) => (t.id === saved.id ? saved : t)).sort(byDueDate));
        } else {
          if (this.quickText().trim()) this.quickClear();
          this.added(saved);
        }
        this.modalReturn?.focus?.();
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo guardar la tarea.');
      },
    });
  }

  private emptyForm(): TaskForm {
    return { title: '', description: '', clientId: null, type: 'TASK', priority: 'MEDIUM', dueDate: '' };
  }
}

function without(set: ReadonlySet<number>, id: number): ReadonlySet<number> {
  const next = new Set(set);
  next.delete(id);
  return next;
}
