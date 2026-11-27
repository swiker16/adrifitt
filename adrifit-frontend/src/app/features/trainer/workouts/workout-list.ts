import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { WorkoutService } from '../../../core/services/workout.service';
import { NotifyService } from '../../../core/services/notify.service';
import { Workout } from '../../../shared/models/workout.model';
import { LibraryTabs } from '../library/library-tabs';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import { Assignees } from '../library/assignees';
import { PickerItem, TemplatePicker } from '../library/template-picker';
import {
  LEVEL_LABELS, LibraryFilter, Visual, WORKOUT_FILTERS, editedAgo, fullDate, matchesSearch, passesFilter, plural, workoutVisual,
} from '../library/library';
import { ConfirmService } from '../../../core/services/confirm.service';

/** What a card shows, computed once per list. */
interface Card {
  w: Workout;
  visual: Visual;
  /** "Intermedio · 8 semanas" (or the exercises when it has neither). */
  meta: string;
  /** Days per week for the 7-segment bar (null: unknown). */
  days: number | null;
  edited: string;
  editedTitle: string;
  actions: MenuAction[];
}

/** Library › Rutinas (mockup 07): the trainer's routine templates as cards, with search and filters. */
@Component({
  selector: 'app-workout-list',
  imports: [RouterLink, MatIconModule, LibraryTabs, LibraryMenu, Assignees, TemplatePicker],
  templateUrl: './workout-list.html',
  styleUrl: './workout-list.scss',
})
export class WorkoutList {
  private readonly workoutService = inject(WorkoutService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  readonly workouts = signal<Workout[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  /** Routine being duplicated or deleted (its card is dimmed). */
  readonly busyId = signal<number | null>(null);
  /** Card whose menu is open (drawn above the others). */
  readonly menuId = signal<number | null>(null);
  readonly pickerOpen = signal(false);

  readonly search = signal('');
  readonly filters = WORKOUT_FILTERS;
  readonly filter = signal<LibraryFilter>(WORKOUT_FILTERS[0]);

  /** Clients with a routine: each client has one active routine at most. */
  readonly assignedTotal = computed(() => this.workouts().reduce((sum, w) => sum + (w.assignedCount ?? 0), 0));
  readonly summary = computed(() =>
    `${plural(this.workouts().length, 'plantilla', 'plantillas')} · ${plural(this.assignedTotal(), 'cliente', 'clientes')} con rutina asignada`);

  readonly cards = computed((): Card[] => this.workouts().map((w) => this.card(w)));
  readonly shown = computed(() => {
    const q = this.search();
    const f = this.filter();
    return this.cards().filter((c) => matchesSearch(q, c.w.name, c.w.objective) && passesFilter(f, c.w.name, c.w.objective, c.w.level));
  });

  readonly pickerItems = computed((): PickerItem[] =>
    this.cards().map((c) => ({ id: c.w.id, name: c.w.name, meta: c.meta + (c.days ? ` · ${plural(c.days, 'día', 'días')}` : ''), extra: c.w.objective })));

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.workoutService.findAll().subscribe({
      next: (w) => { this.workouts.set(w); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  private card(w: Workout): Card {
    const parts: string[] = [];
    if (w.level) parts.push(LEVEL_LABELS[w.level]);
    if (w.durationWeeks) parts.push(plural(w.durationWeeks, 'semana', 'semanas'));
    if (!parts.length) parts.push(plural(w.exercises?.length ?? 0, 'ejercicio', 'ejercicios'));
    const dayNumbers = new Set((w.exercises ?? []).map((e) => e.dayNumber).filter((n) => n != null));
    const days = w.daysPerWeek || dayNumbers.size || null;
    const edited = w.updatedAt ?? w.createdAt;
    const using = w.assignedCount ?? 0;
    return {
      w,
      visual: workoutVisual(w.name, w.objective),
      meta: parts.join(' · '),
      days: days ? Math.min(days, 7) : null,
      edited: editedAgo(edited),
      editedTitle: 'Última edición: ' + fullDate(edited),
      actions: [
        { key: 'edit', label: 'Editar', icon: 'edit' },
        { key: 'duplicate', label: 'Duplicar', icon: 'content_copy' },
        { key: 'assign', label: 'Asignar', icon: 'person_add' },
        using > 0
          ? { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true, disabled: true,
              hint: `La ${using === 1 ? 'usa 1 cliente' : `usan ${using} clientes`}: asígnales otra antes` }
          : { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true },
      ],
    };
  }

  readonly week = [1, 2, 3, 4, 5, 6, 7];

  menuLabel(w: Workout): string {
    return `Acciones de «${w.name}»`;
  }

  onMenu(w: Workout, key: string): void {
    switch (key) {
      case 'edit': this.router.navigate(['/trainer/workouts', w.id, 'edit']); break;
      case 'duplicate': this.duplicate(w.id); break;
      // The detail has the client picker, the PDF and who has it now: it opens with the picker focused.
      case 'assign': this.router.navigate(['/trainer/workouts', w.id], { queryParams: { asignar: 1 } }); break;
      case 'delete': this.delete(w); break;
    }
  }

  /** Makes a copy and opens it in the editor (also "Duplicar plantilla"). */
  duplicate(id: number): void {
    if (this.busyId() !== null) return;
    this.busyId.set(id);
    this.workoutService.duplicate(id).subscribe({
      next: (copy) => {
        this.busyId.set(null);
        this.pickerOpen.set(false);
        this.notify.success(`Copia creada: «${copy.name}». Cámbiale el nombre y lo que necesites.`);
        this.router.navigate(['/trainer/workouts', copy.id, 'edit']);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo duplicar la rutina.');
      },
    });
  }

  async delete(w: Workout): Promise<void> {
    const count = w.assignedCount ?? 0;
    if (count > 0) {
      this.notify.error(`«${w.name}» es la rutina activa de ${plural(count, 'cliente', 'clientes')}. Asígnales otra antes de eliminarla.`);
      return;
    }
    if (!await this.confirmer.ask(`¿Eliminar «${w.name}»? No se puede deshacer.`)) return;
    this.busyId.set(w.id);
    this.workoutService.delete(w.id).subscribe({
      next: () => {
        this.workouts.update((list) => list.filter((x) => x.id !== w.id));
        this.busyId.set(null);
        this.notify.success('Rutina eliminada.');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo eliminar la rutina.');
      },
    });
  }

  clearFilters(): void {
    this.search.set('');
    this.filter.set(WORKOUT_FILTERS[0]);
  }
}
