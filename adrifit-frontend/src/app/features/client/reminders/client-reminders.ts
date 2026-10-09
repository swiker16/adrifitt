import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { catchError, forkJoin, of } from 'rxjs';
import { PlannerService } from '../../../core/services/planner.service';
import { DietService } from '../../../core/services/diet.service';
import { PushAvailability, PushService } from '../../../core/services/push.service';
import { NotifyService } from '../../../core/services/notify.service';
import {
  Reminder, ReminderKind, ReminderRequest, Supplement, WEEKDAYS, weekdaysLabel,
} from '../../../shared/models/planner.model';
import { ClientDiet } from '../../../shared/models/diet.model';
import { mealMinutes } from '../diet/diet-day.utils';

interface MealOption { name: string; time: string | null; }

interface Draft {
  id: number | null;
  kind: ReminderKind;
  title: string;
  time: string;
  weekdays: number[];
  mealName: string | null;
  supplementId: number | null;
  enabled: boolean;
}

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

/** "08:30" from a meal's free-text hour ("8:30", "08.30h"…), or null. */
export function hhmm(time: string | null | undefined): string | null {
  const m = mealMinutes(time);
  if (m == null) return null;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/**
 * "Recordatorios": the client's notifications for its meals, its supplements or anything else, on the
 * weekdays and at the hour it chooses. Each one comes with "Posponer 15 min" and "Hecho".
 */
@Component({
  selector: 'app-client-reminders',
  imports: [RouterLink, MatIconModule, A11yModule],
  templateUrl: './client-reminders.html',
  styleUrl: './client-reminders.scss',
})
export class ClientReminders implements OnInit {
  private readonly planner = inject(PlannerService);
  private readonly dietService = inject(DietService);
  private readonly push = inject(PushService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly weekdays = WEEKDAYS;
  readonly daysLabel = weekdaysLabel;
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly reminders = signal<Reminder[]>([]);
  readonly supplements = signal<Supplement[]>([]);
  readonly meals = signal<MealOption[]>([]);

  readonly pushState = signal<PushAvailability | 'off' | 'on' | 'checking'>('checking');
  readonly enabling = signal(false);

  readonly draft = signal<Draft | null>(null);
  readonly saving = signal(false);
  readonly confirmDelete = signal(false);
  readonly busyId = signal<number | null>(null);

  readonly kinds: ReminderKind[] = ['MEAL', 'SUPPLEMENT', 'OTHER'];
  readonly kindLabel: Record<ReminderKind, string> = { MEAL: 'Comida', SUPPLEMENT: 'Suplemento', OTHER: 'Otro' };
  readonly kindIcon: Record<ReminderKind, string> = { MEAL: 'restaurant', SUPPLEMENT: 'medication', OTHER: 'alarm' };

  readonly draftInvalid = computed(() => {
    const d = this.draft();
    if (!d) return true;
    return !d.title.trim() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time) || !d.weekdays.length
      || (d.kind === 'SUPPLEMENT' && d.supplementId == null);
  });

  ngOnInit(): void {
    this.load();
    void this.checkPush();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      reminders: this.planner.myReminders(),
      supplements: this.planner.mySupplements().pipe(catchError(() => of([] as Supplement[]))),
      diet: this.dietService.getMyDiet().pipe(catchError(() => of(null as ClientDiet | null))),
    }).subscribe({
      next: ({ reminders, supplements, diet }) => {
        this.reminders.set(reminders);
        this.supplements.set(supplements);
        this.meals.set(mealOptions(diet));
        this.loading.set(false);
        this.openFromLink();
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  /** ?suplemento=ID or ?comida=Desayuno (from "Mis suplementos" or "Mi dieta"): the form already filled. */
  private openFromLink(): void {
    const q = this.route.snapshot.queryParamMap;
    const supplementId = Number(q.get('suplemento'));
    const meal = q.get('comida');
    if (supplementId) {
      const s = this.supplements().find((x) => x.id === supplementId);
      if (s) this.startNew('SUPPLEMENT', s.id);
    } else if (meal) {
      this.startNew('MEAL', null, meal);
    }
    if (supplementId || meal) this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  // ── Notifications on this phone ──

  private async checkPush(): Promise<void> {
    const a = this.push.availability();
    if (a !== 'available') {
      this.pushState.set(a);
      return;
    }
    try {
      const st = await this.push.status();
      this.pushState.set(st.subscribed ? 'on' : 'off');
    } catch {
      this.pushState.set('off');
    }
  }

  async enablePush(): Promise<void> {
    if (this.enabling()) return;
    this.enabling.set(true);
    try {
      await this.push.enable();
      this.pushState.set('on');
      this.notify.success('Notificaciones activadas en este móvil.');
    } catch {
      this.pushState.set(this.push.availability() === 'denied' ? 'denied' : 'off');
      this.notify.error(null, 'No se pudieron activar las notificaciones.');
    } finally {
      this.enabling.set(false);
    }
  }

  // ── List ──

  supplementName(id: number | null): string {
    return this.supplements().find((s) => s.id === id)?.name ?? '';
  }

  toggle(r: Reminder): void {
    if (this.busyId()) return;
    this.busyId.set(r.id);
    this.planner.updateReminder(r.id, { ...this.requestOf(r), enabled: !r.enabled }).subscribe({
      next: (saved) => {
        this.reminders.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
        this.busyId.set(null);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo cambiar el recordatorio.');
      },
    });
  }

  // ── Form ──

  startNew(kind: ReminderKind = 'MEAL', supplementId: number | null = null, mealName: string | null = null): void {
    const d: Draft = { id: null, kind, title: '', time: '09:00', weekdays: [...ALL_DAYS], mealName: null, supplementId: null, enabled: true };
    this.draft.set(d);
    this.confirmDelete.set(false);
    if (kind === 'MEAL') this.pickMeal(mealName ?? this.meals()[0]?.name ?? null);
    if (kind === 'SUPPLEMENT') this.pickSupplement(supplementId ?? this.supplements()[0]?.id ?? null);
  }

  edit(r: Reminder): void {
    this.draft.set({ id: r.id, kind: r.kind, title: r.title, time: r.time, weekdays: [...r.weekdays], mealName: r.mealName,
      supplementId: r.supplementId, enabled: r.enabled });
    this.confirmDelete.set(false);
  }

  close(): void {
    this.draft.set(null);
  }

  setKind(kind: ReminderKind): void {
    const d = this.draft();
    if (!d || d.kind === kind) return;
    this.draft.set({ ...d, kind, title: '', mealName: null, supplementId: null });
    if (kind === 'MEAL') this.pickMeal(this.meals()[0]?.name ?? null);
    if (kind === 'SUPPLEMENT') this.pickSupplement(this.supplements()[0]?.id ?? null);
  }

  /** A meal of the diet: its name and its hour (if the trainer wrote one). */
  pickMeal(name: string | null): void {
    const d = this.draft();
    if (!d) return;
    const meal = this.meals().find((m) => m.name === name);
    this.draft.set({ ...d, mealName: name, title: name ?? d.title, time: hhmm(meal?.time) ?? d.time });
  }

  pickSupplement(id: number | null): void {
    const d = this.draft();
    if (!d) return;
    const s = this.supplements().find((x) => x.id === id);
    this.draft.set({ ...d, supplementId: id, title: s?.name ?? d.title, time: s?.suggestedTime ?? d.time });
  }

  patch(change: Partial<Draft>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...change });
  }

  toggleDay(n: number): void {
    const d = this.draft();
    if (!d) return;
    const has = d.weekdays.includes(n);
    this.patch({ weekdays: has ? d.weekdays.filter((x) => x !== n) : [...d.weekdays, n].sort() });
  }

  setDays(days: number[]): void {
    this.patch({ weekdays: [...days] });
  }

  save(): void {
    const d = this.draft();
    if (!d || this.draftInvalid() || this.saving()) return;
    this.saving.set(true);
    const request: ReminderRequest = {
      kind: d.kind, title: d.title.trim(), time: d.time, weekdays: d.weekdays, mealName: d.kind === 'MEAL' ? d.mealName : null,
      supplementId: d.kind === 'SUPPLEMENT' ? d.supplementId : null, enabled: d.enabled,
    };
    const call = d.id == null ? this.planner.createReminder(request) : this.planner.updateReminder(d.id, request);
    call.subscribe({
      next: (saved) => {
        this.reminders.update((list) =>
          [...list.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.time.localeCompare(b.time) || a.id - b.id));
        this.saving.set(false);
        this.draft.set(null);
        this.notify.success(d.id == null ? 'Recordatorio creado.' : 'Recordatorio guardado.');
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo guardar el recordatorio.');
      },
    });
  }

  remove(): void {
    const d = this.draft();
    if (!d?.id || this.saving()) return;
    this.saving.set(true);
    this.planner.deleteReminder(d.id).subscribe({
      next: () => {
        this.reminders.update((list) => list.filter((x) => x.id !== d.id));
        this.saving.set(false);
        this.draft.set(null);
        this.notify.success('Recordatorio eliminado.');
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo eliminar el recordatorio.');
      },
    });
  }

  private requestOf(r: Reminder): ReminderRequest {
    return { kind: r.kind, title: r.title, time: r.time, weekdays: r.weekdays, mealName: r.mealName, supplementId: r.supplementId,
      enabled: r.enabled };
  }
}

/** The meals of the diet by name (once each, in order), with the first hour found. */
function mealOptions(diet: ClientDiet | null): MealOption[] {
  const out: MealOption[] = [];
  for (const day of diet?.diet?.days ?? []) {
    for (const meal of day.meals ?? []) {
      const name = meal.name?.trim();
      if (!name) continue;
      const found = out.find((o) => o.name.toLowerCase() === name.toLowerCase());
      if (!found) out.push({ name, time: meal.time ?? null });
      else if (!found.time && meal.time) found.time = meal.time;
    }
  }
  return out;
}
