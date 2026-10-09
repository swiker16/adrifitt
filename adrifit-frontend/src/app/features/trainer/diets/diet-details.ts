import {
  Component, DestroyRef, ElementRef, Injector, LOCALE_ID, afterNextRender, computed, effect, inject, input, signal, untracked,
  viewChild, viewChildren,
} from '@angular/core';
import { NgTemplateOutlet, formatNumber } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription } from 'rxjs';
import { DietService } from '../../../core/services/diet.service';
import { ClientService } from '../../../core/services/client.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage, isoDate, saveBlob } from '../../../shared/utils/download';
import { ActiveDietAssignment, Diet, DietClient, DietDay, DietMeal } from '../../../shared/models/diet.model';
import { Client } from '../../../shared/models/client.model';

/** kcal and macros of a food, an alternative, a meal or a day (any of them may be missing). */
interface Macros {
  calories?: number | null;
  proteinGrams?: number | null;
  carbsGrams?: number | null;
  fatGrams?: number | null;
}

/** Share of the energy of each macro (P×4, HC×4, G×9), in whole percentages that add up to 100. */
export interface EnergySplit {
  protein: number;
  carbs: number;
  fat: number;
}

const AVATAR_TONES = ['violet', 'info', 'success', 'danger', 'brand'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** Width of the day card from which the meals go in two columns. */
const TWO_COLUMNS_FROM = 600;

@Component({
  selector: 'app-diet-details',
  imports: [RouterLink, FormsModule, NgTemplateOutlet, MatIconModule],
  templateUrl: './diet-details.html',
  styleUrl: './diet-details.scss',
})
export class DietDetails {
  private readonly dietService = inject(DietService);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);

  /** Bound from the :id route param (withComponentInputBinding): "Duplicar" opens the copy in this same page. */
  readonly id = input.required<string>();
  /** ?asignar=1 from the library: open with the client picker focused. */
  readonly asignar = input<string | undefined>();
  private readonly injector = inject(Injector);

  readonly diet = signal<Diet | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly activeDayIndex = signal(0);
  readonly filling = signal(false);
  readonly downloading = signal(false);
  readonly duplicating = signal(false);
  readonly toggling = signal(false);

  /** Clients who follow this diet now; null while loading or if it failed (the card is hidden). */
  readonly activeClients = signal<DietClient[] | null>(null);

  // ── Assign to a client ──────────────────────────────────────────────────
  readonly clients = signal<Client[]>([]);
  /** Active diet of each client; null when it could not be loaded (then the assignment asks anyway). */
  readonly assignments = signal<Map<number, ActiveDietAssignment> | null>(null);
  readonly selectedClientId = signal<number | null>(null);
  readonly selectedClient = computed(() => this.clients().find((c) => c.id === this.selectedClientId()) ?? null);
  readonly startDate = signal(isoDate());
  readonly note = signal('');
  readonly assigning = signal(false);
  readonly assignResult = signal<{ ok: boolean; text: string } | null>(null);

  readonly hasMacros = computed(() => {
    const d = this.diet();
    return !!d && !!(d.totalCalories || d.totalProtein || d.totalCarbs || d.totalFat);
  });

  /** Energy split of the average day: P×4, HC×4 and G×9 over the energy of the three. */
  readonly energySplit = computed((): EnergySplit | null => {
    const d = this.diet();
    if (!d) return null;
    const kcal = [(d.totalProtein ?? 0) * 4, (d.totalCarbs ?? 0) * 4, (d.totalFat ?? 0) * 9];
    const total = kcal[0] + kcal[1] + kcal[2];
    if (total <= 0) return null;
    const [protein, carbs, fat] = wholePercents(kcal.map((k) => (k / total) * 100));
    return { protein, carbs, fat };
  });

  readonly activeDay = computed((): DietDay | null => {
    const days = this.diet()?.days ?? [];
    return days[this.activeDayIndex()] ?? days[0] ?? null;
  });

  /**
   * Meals of the day in two columns (first, third… | second, fourth…), like the mockup, when the card is
   * wide enough; one column otherwise. The page order matches what is seen in both cases.
   */
  readonly mealColumns = computed((): DietMeal[][] => {
    const meals = this.activeDay()?.meals ?? [];
    if (!this.twoColumns()) return [meals];
    return [meals.filter((_, i) => i % 2 === 0), meals.filter((_, i) => i % 2 === 1)].filter((c) => c.length);
  });

  private readonly twoColumns = signal(false);
  private readonly mealsBox = viewChild<ElementRef<HTMLElement>>('mealsBox');
  private readonly tabs = viewChildren<ElementRef<HTMLButtonElement>>('tab');
  private requests: Subscription[] = [];

  constructor() {
    effect(() => {
      const id = Number(this.id());
      untracked(() => this.load(id));
    });
    // Two columns of meals depend on the width of the day card, not of the window (side column, menu…).
    effect((onCleanup) => {
      const box = this.mealsBox()?.nativeElement;
      if (!box || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(([entry]) => this.twoColumns.set(entry.contentRect.width >= TWO_COLUMNS_FROM));
      observer.observe(box);
      onCleanup(() => observer.disconnect());
    });
    this.clientService.findAll().subscribe({
      next: (c) => this.clients.set([...c].sort((a, b) => fullName(a).localeCompare(fullName(b), 'es'))),
      error: (err) => this.notify.error(err, 'No se pudo cargar la lista de clientes para asignar la dieta.'),
    });
    inject(DestroyRef).onDestroy(() => this.requests.forEach((s) => s.unsubscribe()));
  }

  private load(id: number): void {
    this.requests.forEach((s) => s.unsubscribe());
    this.loading.set(true);
    this.error.set(false);
    this.diet.set(null);
    this.activeDayIndex.set(0);
    this.activeClients.set(null);
    this.assignResult.set(null);
    this.requests = [
      this.dietService.findById(id).subscribe({
        next: (d) => {
          this.diet.set(d);
          this.loading.set(false);
          if (this.asignar()) this.focusAssign();
        },
        error: () => { this.error.set(true); this.loading.set(false); },
      }),
    ];
    this.loadFollowers(id);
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

  /** "La siguen ahora" and the active diet of each client (picker): again after assigning. */
  private loadFollowers(id: number): void {
    this.requests.push(
      this.dietService.activeClients(id).subscribe({
        next: (list) => this.activeClients.set(list),
        error: () => this.activeClients.set(null),
      }),
      this.dietService.activeAssignments().subscribe({
        next: (list) => this.assignments.set(new Map(list.map((a) => [a.clientId, a]))),
        error: () => this.assignments.set(null),
      }),
    );
  }

  // ── Macros ──────────────────────────────────────────────────────────────

  /**
   * Foods and alternatives still without kcal/macros that filling can fix: a row without a quantity
   * ("o pan integral") never gets macros, so it doesn't count.
   */
  missingMacros(): number {
    return (this.diet()?.days ?? []).flatMap((d) => d.meals ?? []).flatMap((m) => m.foods ?? [])
      .flatMap((f) => [f, ...(f.alternatives ?? [])])
      .filter((x) => !this.hasOwnMacros(x) && x.quantity != null && +x.quantity > 0).length;
  }

  hasOwnMacros(x: Macros): boolean {
    return [x.calories, x.proteinGrams, x.carbsGrams, x.fatGrams].some((v) => v !== null && v !== undefined);
  }

  /** "Hacendado · Mercadona" of a food or alternative picked from the food catalog. */
  origin(x: { brand?: string; supermarket?: string }): string {
    return [x.brand, x.supermarket].filter((v) => !!v).join(' · ');
  }

  /** Fills kcal and macros from the food catalog; `overwrite` recalculates the ones already set too. */
  fillMacros(overwrite = false): void {
    const id = this.diet()?.id;
    if (!id || this.filling()) return;
    if (overwrite && !confirm('Se volverán a calcular con la base de alimentos las kcal y macros de los alimentos y alternativas, también los que escribiste a mano (los elegidos de un supermercado se mantienen). ¿Continuar?')) return;
    this.filling.set(true);
    this.dietService.fillMacros(id, overwrite).subscribe({
      next: (r) => {
        this.diet.set(r.diet);
        this.filling.set(false);
        const done = `${r.calculated} de ${r.total} alimentos y alternativas con macros.`;
        if (r.missing.length) {
          this.snackBar.open(`${done} Sin calcular: ${r.missing.join(', ')}.`, 'Cerrar', { duration: 12000 });
        } else {
          this.notify.success(done);
        }
      },
      error: (err) => {
        this.filling.set(false);
        this.notify.error(err, 'No se han podido calcular los macros.');
      },
    });
  }

  /** Diet totals add up every day type; shown as the average per day. */
  perDay(total: number | null | undefined): number {
    const days = this.diet()?.days?.length || 1;
    return (total ?? 0) / days;
  }

  /** 1.948 / 8,1 (Spanish format); "—" when missing. */
  num(value: number | null | undefined, decimals = 0): string {
    return value === null || value === undefined ? '—' : formatNumber(value, this.locale, `1.0-${decimals}`);
  }

  /** "P 8,1 · HC 35,4 · G 4,2" */
  macroLine(x: Macros, decimals = 1): string {
    return `P ${this.num(x.proteinGrams, decimals)} · HC ${this.num(x.carbsGrams, decimals)} · G ${this.num(x.fatGrams, decimals)}`;
  }

  /** "P 34 · HC 52 · G 7" of a meal (its totals, rounded). */
  totalsLine(x: { totalProtein?: number; totalCarbs?: number; totalFat?: number }): string {
    return `P ${this.num(x.totalProtein)} · HC ${this.num(x.totalCarbs)} · G ${this.num(x.totalFat)}`;
  }

  /** "60 g", "1 ud"; empty without a quantity. */
  qty(x: { quantity?: number; unit?: string }): string {
    if (x.quantity === null || x.quantity === undefined) return x.unit ?? '';
    return this.num(x.quantity, 1) + (x.unit ? ' ' + x.unit : '');
  }

  // ── Days ────────────────────────────────────────────────────────────────

  /** "Día 1 · Entreno" (the name alone when it already says the day). */
  dayTitle(day: DietDay, index: number): string {
    const name = day.name?.trim() ?? '';
    if (/^d[ií]a\b/i.test(name)) return name;
    const label = `Día ${day.dayNumber ?? index + 1}`;
    return name ? `${label} · ${name}` : label;
  }

  /** "1.948 kcal · 4 comidas" */
  daySubtitle(day: DietDay): string {
    const meals = day.mealCount ?? day.meals?.length ?? 0;
    const count = `${meals} ${meals === 1 ? 'comida' : 'comidas'}`;
    return day.totalCalories ? `${this.num(day.totalCalories)} kcal · ${count}` : count;
  }

  selectDay(index: number): void {
    this.activeDayIndex.set(index);
  }

  /** Arrow keys, Home and End move between the day tabs (WAI-ARIA tabs pattern). */
  onTabKey(event: KeyboardEvent, index: number): void {
    const last = (this.diet()?.days.length ?? 1) - 1;
    const next = event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1;
    if (next < 0) return;
    event.preventDefault();
    this.selectDay(next);
    this.tabs()[next]?.nativeElement.focus();
  }

  // ── Header actions ──────────────────────────────────────────────────────

  downloadPdf(): void {
    const d = this.diet();
    if (!d || this.downloading()) return;
    this.downloading.set(true);
    this.dietService.downloadPdf(d.id).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        saveBlob(blob, `dieta-${slug(d.name) || d.id}.pdf`);
      },
      error: (err) => {
        this.downloading.set(false);
        this.notify.error(err, 'No se pudo descargar el PDF de la dieta.');
      },
    });
  }

  duplicate(): void {
    const d = this.diet();
    if (!d || this.duplicating()) return;
    this.duplicating.set(true);
    this.dietService.duplicate(d.id).subscribe({
      next: (copy) => {
        this.duplicating.set(false);
        this.notify.success(`Dieta duplicada: «${copy.name}».`);
        this.router.navigate(['/trainer/diets', copy.id]);
      },
      error: (err) => {
        this.duplicating.set(false);
        this.notify.error(err, 'No se pudo duplicar la dieta.');
      },
    });
  }

  toggleStatus(): void {
    const d = this.diet();
    if (!d || this.toggling()) return;
    this.toggling.set(true);
    this.dietService.toggleStatus(d.id).subscribe({
      next: (r) => {
        this.toggling.set(false);
        this.diet.update((old) => (old ? { ...old, active: r.active } : null));
        this.notify.success(r.active ? 'Dieta activada: ya se puede asignar.' : 'Dieta desactivada: no se podrá asignar hasta que la actives.');
      },
      error: (err) => {
        this.toggling.set(false);
        this.notify.error(err, 'No se pudo cambiar el estado de la dieta.');
      },
    });
  }

  delete(): void {
    const id = this.diet()?.id;
    if (!id || !confirm('¿Eliminar esta dieta? Solo se puede si no está asignada activamente.')) return;
    this.dietService.delete(id).subscribe({
      next: () => {
        this.notify.success('Dieta eliminada.');
        this.router.navigate(['/trainer/biblioteca/dietas']);
      },
      error: (err) => this.notify.error(err, 'No se pudo eliminar.'),
    });
  }

  // ── Assign to a client ──────────────────────────────────────────────────

  /** "sin dieta activa", "ya sigue esta dieta", "con «Volumen»"; empty while unknown. */
  clientStatus(clientId: number): string {
    const map = this.assignments();
    if (!map) return '';
    const a = map.get(clientId);
    if (!a) return 'sin dieta activa';
    return a.dietId === this.diet()?.id ? 'ya sigue esta dieta' : `con «${a.dietName}»`;
  }

  assign(): void {
    const d = this.diet();
    const client = this.selectedClient();
    if (!d || !client || !d.active || this.assigning()) return;
    const name = fullName(client);
    const current = this.assignments()?.get(client.id);
    // The server replaces the active diet: say so before.
    const question = !this.assignments()
      ? `Si ${name} ya tiene una dieta activa, esta la sustituirá. ¿Continuar?`
      : !current ? null
      : current.dietId === d.id ? `${name} ya sigue esta dieta. Se volverá a asignar desde la fecha elegida. ¿Continuar?`
      : `Sustituirá a «${current.dietName}», la dieta activa de ${name}. ¿Continuar?`;
    if (question && !confirm(question)) return;
    this.assigning.set(true);
    this.assignResult.set(null);
    const note = this.note().trim();
    this.dietService.assignToClient(client.id, {
      dietId: d.id,
      startDate: this.startDate() || undefined,
      trainerNotes: note || undefined,
    }).subscribe({
      next: () => {
        this.assigning.set(false);
        this.note.set('');
        this.assignResult.set({ ok: true, text: `Dieta asignada a ${name}.` });
        this.loadFollowers(d.id);
      },
      error: (err) => {
        this.assigning.set(false);
        this.assignResult.set({ ok: false, text: apiErrorMessage(err, 'No se pudo asignar la dieta.') });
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

  /** "desde el 14 sep · 4 semanas", "desde el 5 oct · esta semana", "desde hoy", "empieza el 12 oct". */
  since(c: DietClient): string {
    const start = c.startDate ? localDate(c.startDate) : new Date(c.assignedAt);
    if (Number.isNaN(start.getTime())) return '';
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const now = new Date();
    const days = Math.round((day(now) - day(start)) / 86_400_000);
    const date = `${start.getDate()} ${MONTHS[start.getMonth()]}${start.getFullYear() !== now.getFullYear() ? ' ' + start.getFullYear() : ''}`;
    if (days < 0) return `empieza el ${date}`;
    if (days === 0) return 'desde hoy';
    const weeks = Math.floor(days / 7);
    return `desde el ${date} · ${weeks === 0 ? 'esta semana' : weeks === 1 ? '1 semana' : weeks + ' semanas'}`;
  }
}

function fullName(c: { firstName?: string; lastName?: string }): string {
  return `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
}

/** yyyy-MM-dd as a local date (new Date('2026-09-14') would be UTC midnight). */
function localDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** "Definición 1.950 kcal" → "definicion-1-950-kcal" (file name). */
function slug(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/** Rounds percentages so that they still add up to 100 (largest remainder first). */
export function wholePercents(values: number[]): number[] {
  const floors = values.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = values.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]++;
    left--;
  }
  return floors;
}
