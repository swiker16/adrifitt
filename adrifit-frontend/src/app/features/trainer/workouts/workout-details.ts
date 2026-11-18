import {
  Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, viewChildren,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { Subscription } from 'rxjs';
import { WorkoutService } from '../../../core/services/workout.service';
import { ClientService } from '../../../core/services/client.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import { BLOCK_TYPE_ORDER, blockMeta, estimatedMinutes } from '../../../shared/utils/blocks';
import { BlockType, Workout, WorkoutClient, WorkoutExercise } from '../../../shared/models/workout.model';
import { Client } from '../../../shared/models/client.model';
import { ExerciseBlocks } from '../../../shared/components/exercise-blocks';
import { DemoVideoButton } from '../../../shared/components/demo-video-button';

/** One tab: a training day, or every exercise of an old routine without days. */
export interface DayGroup {
  key: string;
  /** "Día 1", or "Ejercicios" for a routine without days. */
  title: string;
  /** "Torso A · 5 ej." */
  subtitle: string;
  exercises: WorkoutExercise[];
  /** Series that count (the server already leaves the warm-ups out). */
  sets: number;
  minutes: number;
  /** Series per muscle group, in the order the exercises come. */
  muscles: { name: string; sets: number }[];
}

export interface BlockTypeCount {
  type: BlockType;
  code: string;
  label: string;
  cls: string;
  count: number;
}

const AVATAR_TONES = ['violet', 'info', 'success', 'danger', 'brand'];

@Component({
  selector: 'app-workout-details',
  imports: [RouterLink, DatePipe, FormsModule, MatIconModule, ExerciseBlocks, DemoVideoButton],
  templateUrl: './workout-details.html',
  styleUrl: './workout-details.scss',
})
export class WorkoutDetails {
  private readonly workoutService = inject(WorkoutService);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  readonly id = input.required<string>();
  /** ?asignar=1 from the library: open with the client picker focused. */
  readonly asignar = input<string | undefined>();
  private readonly injector = inject(Injector);

  readonly workout = signal<Workout | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);

  /** Clients with this routine active; null while loading or if it failed (the card is hidden). */
  readonly activeClients = signal<WorkoutClient[] | null>(null);

  readonly clients = signal<Client[]>([]);
  readonly selectedClientId = signal<number | null>(null);
  readonly selectedClient = computed(() => this.clients().find((c) => c.id === this.selectedClientId()) ?? null);
  readonly assigning = signal(false);
  readonly assignResult = signal<{ ok: boolean; text: string } | null>(null);
  readonly downloading = signal(false);
  readonly duplicating = signal(false);

  readonly days = computed((): DayGroup[] => {
    const exercises = this.workout()?.exercises ?? [];
    if (!exercises.length) return [];
    if (!exercises.some((e) => e.dayNumber)) {
      return [this.group('all', 'Ejercicios', null, exercises)];
    }
    const map = new Map<number, { name: string | null; exercises: WorkoutExercise[] }>();
    for (const ex of exercises) {
      const n = ex.dayNumber ?? 1;
      if (!map.has(n)) map.set(n, { name: ex.dayName?.trim() || null, exercises: [] });
      map.get(n)!.exercises.push(ex);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a - b)
      .map(([n, d]) => this.group(`d${n}`, `Día ${n}`, d.name, d.exercises));
  });

  private readonly selectedDay = signal<string | null>(null);
  readonly currentDay = computed(() => {
    const days = this.days();
    return days.find((d) => d.key === this.selectedDay()) ?? days[0] ?? null;
  });

  readonly totalSets = computed(() => (this.workout()?.exercises ?? []).reduce((sum, e) => sum + (e.sets || 0), 0));
  readonly trainingDays = computed(() => {
    const w = this.workout();
    const withDays = this.days().filter((d) => d.key !== 'all').length;
    return withDays || w?.daysPerWeek || 1;
  });

  /** How many blocks of each series type the routine has (legend). */
  readonly blockTypes = computed((): BlockTypeCount[] => {
    const counts = new Map<BlockType, number>();
    for (const ex of this.workout()?.exercises ?? []) {
      for (const b of ex.blocks ?? []) {
        const type = blockMeta(b.type).type;
        counts.set(type, (counts.get(type) ?? 0) + 1);
      }
    }
    return BLOCK_TYPE_ORDER.filter((t) => counts.has(t)).map((t) => {
      const meta = blockMeta(t);
      return { type: t, code: meta.code, label: t === 'NORMAL' ? 'Normal' : meta.label, cls: meta.cls, count: counts.get(t)! };
    });
  });

  private readonly tabs = viewChildren<ElementRef<HTMLButtonElement>>('tab');
  private requests: Subscription[] = [];

  constructor() {
    // Reloads when the id changes (e.g. after "Duplicar" opens the copy in this same page).
    effect(() => {
      const id = Number(this.id());
      untracked(() => this.load(id));
    });
    this.clientService.findAll().subscribe({
      next: (c) => this.clients.set(c),
      error: (err) => this.notify.error(err, 'No se pudo cargar la lista de clientes para asignar la rutina.'),
    });
    inject(DestroyRef).onDestroy(() => this.requests.forEach((s) => s.unsubscribe()));
  }

  private load(id: number): void {
    this.requests.forEach((s) => s.unsubscribe());
    this.loading.set(true);
    this.error.set(false);
    this.workout.set(null);
    this.selectedDay.set(null);
    this.activeClients.set(null);
    this.assignResult.set(null);
    this.requests = [
      this.workoutService.findById(id).subscribe({
        next: (w) => {
          this.workout.set(w);
          this.loading.set(false);
          if (this.asignar()) this.focusAssign();
        },
        error: () => { this.error.set(true); this.loading.set(false); },
      }),
    ];
    this.loadActiveClients(id);
  }

  /** The library's "Asignar" (?asignar=1): once the page is shown, the client picker gets the focus. */
  private focusAssign(): void {
    // After the page with the routine/diet is drawn (change detection runs in the next frame).
    afterNextRender(() => {
      const picker = document.getElementById('assign-client');
      if (!picker) return;
      picker.scrollIntoView({ behavior: 'smooth', block: 'center' });
      picker.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  private loadActiveClients(id: number): void {
    this.requests.push(this.workoutService.activeClients(id).subscribe({
      next: (list) => this.activeClients.set(list),
      error: () => this.activeClients.set(null),
    }));
  }

  private group(key: string, title: string, name: string | null, exercises: WorkoutExercise[]): DayGroup {
    const muscles = new Map<string, number>();
    for (const ex of exercises) {
      const m = ex.muscleGroup?.trim() || 'Sin grupo';
      muscles.set(m, (muscles.get(m) ?? 0) + (ex.sets || 0));
    }
    const count = `${exercises.length} ej.`;
    const sets = exercises.reduce((sum, e) => sum + (e.sets || 0), 0);
    return {
      key,
      title,
      subtitle: name && name !== title ? `${name} · ${count}` : count,
      exercises,
      sets,
      minutes: estimatedMinutes(exercises),
      // Old routines without muscle groups: just the total.
      muscles: exercises.some((e) => e.muscleGroup?.trim())
        ? Array.from(muscles, ([n, s]) => ({ name: n, sets: s }))
        : [{ name: 'Total', sets }],
    };
  }

  selectDay(key: string): void {
    this.selectedDay.set(key);
  }

  /** Arrow keys, Home and End move between the day tabs (WAI-ARIA tabs pattern). */
  onTabKey(event: KeyboardEvent, index: number): void {
    const days = this.days();
    const last = days.length - 1;
    const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    this.selectDay(days[next].key);
    this.tabs()[next]?.nativeElement.focus();
  }

  duplicate(): void {
    const w = this.workout();
    if (!w || this.duplicating()) return;
    this.duplicating.set(true);
    this.workoutService.duplicate(w.id).subscribe({
      next: (copy) => {
        this.duplicating.set(false);
        this.notify.success(`Rutina duplicada: «${copy.name}».`);
        this.router.navigate(['/trainer/workouts', copy.id]);
      },
      error: (err) => {
        this.duplicating.set(false);
        this.notify.error(err, 'No se pudo duplicar la rutina.');
      },
    });
  }

  assignToClient(): void {
    const clientId = this.selectedClientId();
    const w = this.workout();
    if (!clientId || !w) return;
    const client = this.selectedClient();
    this.assigning.set(true);
    this.assignResult.set(null);
    this.workoutService.assignToClient(clientId, { workoutId: w.id }).subscribe({
      next: () => {
        this.assigning.set(false);
        const name = client ? `${client.firstName} ${client.lastName}`.trim() : 'el cliente';
        this.assignResult.set({ ok: true, text: `Rutina asignada a ${name}.` });
        this.loadActiveClients(w.id);
      },
      error: (err) => {
        this.assigning.set(false);
        this.assignResult.set({ ok: false, text: apiErrorMessage(err, 'No se pudo asignar la rutina.') });
      },
    });
  }

  exportPdf(): void {
    const w = this.workout();
    const clientId = this.selectedClientId();
    if (!w || !clientId || this.downloading()) return;
    this.downloading.set(true);
    this.workoutService.downloadPdf(w.id, clientId).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `rutina-${w.name.replace(/\s+/g, '-').toLowerCase()}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (err) => {
        this.downloading.set(false);
        this.notify.error(err, 'No se pudo descargar el PDF de la rutina.');
      },
    });
  }

  initials(first: string | null | undefined, last: string | null | undefined): string {
    return ((first?.trim()[0] ?? '') + (last?.trim()[0] ?? '')).toUpperCase() || '?';
  }

  /** Same colour for the same client everywhere on the page. */
  avatarTone(clientId: number): string {
    return 'tone-' + AVATAR_TONES[Math.abs(clientId) % AVATAR_TONES.length];
  }

  /** "Desde hoy", "Desde ayer", "Desde el 22/09/2026". */
  since(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(new Date()) - day(d)) / 86_400_000);
    if (diff <= 0) return 'Desde hoy';
    if (diff === 1) return 'Desde ayer';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `Desde el ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }
}
