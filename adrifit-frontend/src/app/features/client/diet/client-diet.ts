import { quantityText } from '../../../shared/utils/macros';
import {
  Component, DestroyRef, ElementRef, HostListener, Injector, afterNextRender, computed, inject, signal,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { PlannerService } from '../../../core/services/planner.service';
import { WEEKDAYS, WeekPlan, dayForWeekday, weekdayOf } from '../../../shared/models/planner.model';
import { WeekEditor } from '../week/week-editor';
import { RecipeSheet } from '../../../shared/components/recipe-sheet';
import { SecureImg } from '../../../shared/components/secure-img';
import { Recipe } from '../../../shared/models/recipe.model';
import { recipeMeta } from '../../../shared/utils/recipe-format';
import { HttpErrorResponse } from '@angular/common/http';
import { MatIconModule } from '@angular/material/icon';
import { catchError, forkJoin, map, of } from 'rxjs';
import { DietService } from '../../../core/services/diet.service';
import { NotifyService } from '../../../core/services/notify.service';
import { AuthService } from '../../../core/auth/auth.service';
import { ClientBadgesService } from '../../../core/services/client-badges.service';
import {
  ClientDiet, DietAlternative, DietDay, DietFood, DietLog, DietMeal, UpdateDietLogRequest,
} from '../../../shared/models/diet.model';
import { isoDate, saveBlob } from '../../../shared/utils/download';
import {
  DueMeal, Eaten, NO_TOTALS, Totals, addTotals, dueMeal, eatenOf, kcalDiff, lowerFirst, mealTotals,
  scheduledDayIndex, withMeal, withSwap,
} from './diet-day.utils';

/** Day of the diet picked by the client today: adrifit_diet_day_<user> = { date, dayId }. */
const PICK_PREFIX = 'adrifit_diet_day_';
/** Circumference of the kcal ring (r = 36). */
const RING = 2 * Math.PI * 36;

interface SwapSheet {
  meal: DietMeal;
  food: DietFood;
}

/**
 * Mi dieta: the day of the diet with what the client has eaten against the plan, its meals to tick off
 * (the one that is due by the clock open) and the foods it can swap for one of their alternatives, only
 * for today. The ticks and swaps are kept on the server (GET/PUT /api/client/diet/log).
 */
const RECIPES_OPEN_KEY = 'adrifit_diet_recipes_open';

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/** A weekday in the chips when the client set "Mi semana": the diet day planned for it (null: none). */
export interface DietWeekChip {
  weekday: number;
  /** "Lun", "Mar"… or "Hoy". */
  label: string;
  index: number | null;
  today: boolean;
}

const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/** Long words that don't fit a weekday chip, in their usual short form. */
const SHORT_WORDS: Record<string, string> = { entrenamiento: 'entreno', entrenamientos: 'entreno', competición: 'compe' };

/** A diet day's name made short for a narrow chip: "Días de entrenamiento" → "Entreno". The full name is shown below. */
export function shortDayName(name: string): string {
  const short = name
    .trim()
    .replace(/^d[ií]as?\s+de\s+/i, '')
    .replace(/\p{L}+/gu, (w) => SHORT_WORDS[w.toLowerCase()] ?? w);
  return short ? short[0].toUpperCase() + short.slice(1) : name.trim();
}

@Component({
  selector: 'app-client-diet',
  imports: [DecimalPipe, MatIconModule, RouterLink, WeekEditor, RecipeSheet, SecureImg],
  templateUrl: './client-diet.html',
  styleUrl: './client-diet.scss',
})
export class ClientDietView {
  private readonly dietService = inject(DietService);
  private readonly notify = inject(NotifyService);
  private readonly auth = inject(AuthService);
  private readonly badges = inject(ClientBadgesService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly clientDiet = signal<ClientDiet | null>(null);
  readonly loading = signal(true);
  /** 'no-diet' (404: none assigned yet) or 'error' (offer to retry). */
  readonly error = signal<'' | 'no-diet' | 'error'>('');
  readonly downloading = signal(false);
  /** The lock of the PDF button was tapped: explain why it is locked. */
  readonly pdfHint = signal(false);
  /** Known to be out of the client's plan (until the summary arrives the button just tries). */
  readonly pdfLocked = computed(() => this.badges.badges()?.pdfExportEnabled === false);

  /** Today (yyyy-MM-dd): the ticks and swaps are for this date. Moves on at midnight with the page open. */
  readonly today = signal(isoDate());
  /** Today's log (meals done, foods swapped). */
  readonly log = signal<DietLog>({ date: this.today(), meals: [], swaps: [] });
  /** The log could not be loaded: the page works, but the ticks of today may be missing. */
  readonly logError = signal(false);
  /** Changes on their way to the server ("meal-<id>", "food-<id>"). */
  readonly saving = signal<ReadonlySet<string>>(new Set());
  /** Meals opened or closed by hand (otherwise: only the one that is due is open). */
  readonly opened = signal<ReadonlyMap<number, boolean>>(new Map());
  /** Minutes after midnight, refreshed every minute: the meal that is due moves on with the clock. */
  readonly nowMinutes = signal(minutesNow());

  /** Recipe opened from the recipes section, with "Desayuno · opción 1 de 2". */
  readonly openedRecipe = signal<{ recipe: Recipe; context: string } | null>(null);

  /** The food whose alternatives are shown (sheet) and the one chosen in it. */
  readonly sheet = signal<SwapSheet | null>(null);
  readonly choice = signal<number | null>(null);
  private sheetOpener: HTMLElement | null = null;

  private readonly pickKey = `${PICK_PREFIX}${this.auth.user()?.userId ?? 'anon'}`;
  /** Day picked in the chips today (null: the default one). */
  readonly pickedDayId = signal<number | null>(this.readPick());

  readonly days = computed((): DietDay[] => this.clientDiet()?.diet?.days ?? []);
  readonly doneIds = computed(() => new Set(this.log().meals.map((m) => m.mealId)));
  readonly swaps = computed(() => new Map(this.log().swaps.map((s) => [s.foodId, s.alternativeId] as const)));

  // ── "Mi semana": the diet's days by weekday ──
  private readonly planner = inject(PlannerService);
  readonly week = signal<WeekPlan | null>(null);
  readonly editingWeek = signal(false);
  readonly weekSection = computed(() => {
    const s = this.week()?.diet;
    return s && s.planId === this.clientDiet()?.diet?.id ? s : null;
  });
  readonly weekConfigured = computed(() => !!this.weekSection()?.configured);

  onWeekSaved(plan: WeekPlan): void {
    this.week.set(plan);
    this.editingWeek.set(false);
    this.pickedDayId.set(null);
    this.pickedWeekday.set(null);
  }

  // ── Chips by weekday (when "Mi semana" is set): Lun … Dom in order ──
  readonly todayWeekday = computed(() => weekdayOf(new Date(this.today() + 'T12:00:00')));
  /** Weekday picked in the chips (null: today if it shows today's day, else the first weekday with the shown day). */
  readonly pickedWeekday = signal<number | null>(null);

  readonly weekChips = computed((): DietWeekChip[] => {
    const s = this.weekSection();
    if (!s?.configured || this.days().length < 2) return [];
    const today = this.todayWeekday();
    return [1, 2, 3, 4, 5, 6, 7].map((wd) => {
      const n = dayForWeekday(s, wd);
      const i = typeof n === 'number' ? this.days().findIndex((d, k) => this.dayNumber(d, k) === n) : -1;
      return { weekday: wd, label: wd === today ? 'Hoy' : WEEKDAY_SHORT[wd - 1], index: i >= 0 ? i : null, today: wd === today };
    });
  });

  readonly selectedWeekday = computed((): number | null => {
    const chips = this.weekChips();
    const sel = this.selectedIndex();
    const picked = this.pickedWeekday();
    if (picked != null && chips[picked - 1]?.index === sel) return picked;
    if (chips[this.todayWeekday() - 1]?.index === sel) return this.todayWeekday();
    return chips.find((c) => c.index === sel)?.weekday ?? null;
  });

  pickWeekday(c: DietWeekChip): void {
    if (c.index == null) return;
    this.pickedWeekday.set(c.weekday);
    this.pickDay(c.index);
  }

  onWeekKey(event: KeyboardEvent, index: number): void {
    const chips = this.weekChips();
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    for (let k = 1; k <= chips.length; k++) {
      const c = chips[(index + step * k + chips.length * 7) % chips.length];
      if (c.index != null) {
        this.pickWeekday(c);
        this.focusAfterRender(`diet-week-${c.weekday}`);
        return;
      }
    }
  }

  readonly shortDayName = shortDayName;

  weekdayLong(wd: number): string {
    return WEEKDAYS[wd - 1].long;
  }

  weekChipAria(c: DietWeekChip): string {
    const day = c.index != null ? this.days()[c.index] : null;
    return [WEEKDAYS[c.weekday - 1].long + (c.today ? ', hoy' : ''), day ? this.dayLabel(day) : 'sin día asignado'].join(', ');
  }

  /** Today's day: the client's week when set ("los lunes, día de entreno"), else by the diet's start date. */
  readonly scheduledIndex = computed(() => {
    const cd = this.clientDiet();
    const planned = dayForWeekday(this.weekSection(), weekdayOf(new Date(this.today() + 'T12:00:00')));
    if (typeof planned === 'number') {
      const i = this.days().findIndex((d, k) => this.dayNumber(d, k) === planned);
      if (i >= 0) return i;
    }
    return cd ? scheduledDayIndex(cd.startDate, cd.assignedAt, this.today(), this.days().length) : 0;
  });

  /** Shown day: the one picked today, else the one with meals already ticked today, else today's. */
  readonly selectedIndex = computed(() => {
    const days = this.days();
    const picked = days.findIndex((d) => d.id === this.pickedDayId());
    if (picked >= 0) return picked;
    const done = this.doneIds();
    const ticked = days.findIndex((d) => d.meals.some((m) => done.has(m.id)));
    return ticked >= 0 ? ticked : Math.min(this.scheduledIndex(), Math.max(days.length - 1, 0));
  });

  readonly day = computed((): DietDay | null => this.days()[this.selectedIndex()] ?? null);

  readonly due = computed((): DueMeal | null => {
    const day = this.day();
    const done = this.doneIds();
    return day ? dueMeal(day.meals, (id) => done.has(id), this.nowMinutes()) : null;
  });

  /** Totals of each meal of the shown day, with today's swaps. */
  readonly mealTotals = computed(() => {
    const swaps = this.swaps();
    return new Map((this.day()?.meals ?? []).map((m) => [m.id, mealTotals(m, swaps)] as const));
  });

  /** What has been eaten of the shown day: the meals ticked, with their swaps. */
  readonly dayEaten = computed((): Totals => {
    const done = this.doneIds();
    const totals = this.mealTotals();
    return (this.day()?.meals ?? []).filter((m) => done.has(m.id))
      .reduce((sum, m) => addTotals(sum, totals.get(m.id) ?? NO_TOTALS), NO_TOTALS);
  });

  readonly doneCount = computed(() => {
    const done = this.doneIds();
    return (this.day()?.meals ?? []).filter((m) => done.has(m.id)).length;
  });

  /** Protein, carbs and fat eaten against the plan of the day (only the ones the plan has). */
  readonly bars = computed(() => {
    const d = this.day();
    const e = this.dayEaten();
    if (!d) return [];
    return [
      { label: 'Proteína', cls: 'p', eaten: e.protein, plan: Number(d.totalProtein ?? 0) },
      { label: 'Hidratos', cls: 'c', eaten: e.carbs, plan: Number(d.totalCarbs ?? 0) },
      { label: 'Grasas', cls: 'f', eaten: e.fat, plan: Number(d.totalFat ?? 0) },
    ].filter((b) => b.plan > 0).map((b) => ({ ...b, pct: Math.min((b.eaten / b.plan) * 100, 100) }));
  });

  /** The kcal ring: how much of it is drawn (never past the full circle). */
  readonly ringOffset = computed(() => {
    const plan = Number(this.day()?.totalCalories ?? 0);
    const share = plan > 0 ? Math.min(this.dayEaten().kcal / plan, 1) : 0;
    return RING * (1 - share);
  });
  readonly ring = RING;

  constructor() {
    this.load();
    this.planner.myWeek().subscribe({ next: (w) => this.week.set(w), error: () => this.week.set(null) });
    const timer = setInterval(() => this.tick(), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /** Every minute and when the app comes back to the front: the meal that is due, and a new day at midnight. */
  @HostListener('document:visibilitychange')
  tick(): void {
    if (document.visibilityState === 'hidden') return;
    this.nowMinutes.set(minutesNow());
    const date = isoDate();
    if (date === this.today()) return;
    // A new day: the plan's day, nothing ticked and the original foods back.
    this.today.set(date);
    this.pickedDayId.set(this.readPick());
    this.opened.set(new Map());
    this.closeSwap();
    this.log.set({ date, meals: [], swaps: [] });
    if (this.clientDiet()) this.reloadLog();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    forkJoin({
      diet: this.dietService.getMyDiet(),
      // Without the log the page still works (nothing ticked): say so and let it retry.
      log: this.dietService.getMyLog(this.today()).pipe(
        map((log) => ({ log, failed: false })),
        catchError(() => of({ log: null, failed: true })),
      ),
    }).subscribe({
      next: ({ diet, log }) => {
        this.clientDiet.set(diet);
        this.applyLoadedLog(log.log, log.failed);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.clientDiet.set(null);
        this.error.set(err?.status === 404 ? 'no-diet' : 'error');
        this.loading.set(false);
      },
    });
  }

  reloadLog(): void {
    this.dietService.getMyLog(this.today()).subscribe({
      next: (log) => {
        if (log.date === this.today()) this.applyLoadedLog(log, false);
      },
      error: (err) => this.notify.error(err, 'No se pudo cargar lo que has marcado hoy.'),
    });
  }

  private applyLoadedLog(log: DietLog | null, failed: boolean): void {
    this.logError.set(failed);
    if (log) this.log.set(log);
  }

  // ── Days ────────────────────────────────────────────────────────────────

  dayNumber(day: DietDay, index: number): number {
    return day.dayNumber ?? index + 1;
  }

  /** Bottom line of a day chip: its name, or its meals when the name is just "Día 2". */
  dayLabel(day: DietDay): string {
    const name = day.name?.trim() ?? '';
    if (name && !/^d[ií]a\s*\d+$/i.test(name)) return name;
    const n = day.meals.length;
    return `${n} ${n === 1 ? 'comida' : 'comidas'}`;
  }

  pickDay(index: number): void {
    const day = this.days()[index];
    if (!day) return;
    this.pickedDayId.set(day.id);
    try {
      localStorage.setItem(this.pickKey, JSON.stringify({ date: this.today(), dayId: day.id }));
    } catch {
      // Storage blocked (private mode): the pick lasts while the page is open.
    }
  }

  /** Tabs: arrows / Home / End move to another day (and show it). */
  onDayKey(event: KeyboardEvent, index: number): void {
    const n = this.days().length;
    let next = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % n;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + n) % n;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = n - 1;
    if (next < 0) return;
    event.preventDefault();
    this.pickDay(next);
    this.focusAfterRender(`diet-day-${next}`);
  }

  dayAria(day: DietDay, index: number): string {
    const parts = [`Día ${this.dayNumber(day, index)}`, this.dayLabel(day)];
    if (index === this.scheduledIndex()) parts.push('hoy según tu plan');
    return parts.join(', ');
  }

  private readPick(): number | null {
    try {
      const raw = localStorage.getItem(this.pickKey);
      const pick = raw ? (JSON.parse(raw) as { date?: unknown; dayId?: unknown }) : null;
      // Only today's: tomorrow the plan's day comes back.
      return pick && pick.date === this.today() && typeof pick.dayId === 'number' ? pick.dayId : null;
    } catch {
      return null;
    }
  }

  // ── Meals ───────────────────────────────────────────────────────────────

  isDone(meal: DietMeal): boolean {
    return this.doneIds().has(meal.id);
  }

  isOpen(meal: DietMeal): boolean {
    const byHand = this.opened().get(meal.id);
    if (byHand != null) return byHand;
    return !this.isDone(meal) && this.due()?.id === meal.id;
  }

  toggleOpen(meal: DietMeal): void {
    const open = !this.isOpen(meal);
    this.opened.update((m) => new Map(m).set(meal.id, open));
  }

  totalsOf(meal: DietMeal): Totals {
    return this.mealTotals().get(meal.id) ?? NO_TOTALS;
  }

  isSaving(key: string): boolean {
    return this.saving().has(key);
  }

  /** Ticks a meal (folding it) or unticks it. */
  toggleMeal(meal: DietMeal, from: 'check' | 'button'): void {
    const key = `meal-${meal.id}`;
    if (this.isSaving(key)) return;
    const done = !this.isDone(meal);
    // Back to its default: a meal just ticked folds, one unticked opens again if it is due; unticked from
    // its own button it stays open (the focus stays on that button).
    this.opened.update((m) => {
      const copy = new Map(m);
      if (!done && from === 'button') copy.set(meal.id, true);
      else copy.delete(meal.id);
      return copy;
    });
    if (done && from === 'button') this.focusAfterRender(`meal-head-${meal.id}`);
    this.save(key, { date: this.today(), mealId: meal.id, done },
      (log) => withMeal(log, meal.id, done), (log) => withMeal(log, meal.id, !done),
      done ? 'No se pudo marcar la comida.' : 'No se pudo desmarcar la comida.');
  }

  // ── Foods and their alternatives ────────────────────────────────────────

  /** The food, or what replaces it today. */
  item(food: DietFood): Eaten {
    return eatenOf(food, this.swaps().get(food.id));
  }

  /** "60 g", "2 ud (250 g)" (counted units with their weight). */
  qty(x: { quantity?: number; unit?: string; unitGrams?: number | null }): string {
    if (x.quantity == null) return '';
    return quantityText(x.quantity, x.unit, x.unitGrams);
  }

  /** "P 6,5 · HC 62 · G 0,7" (only the ones it has). */
  macroLine(x: { proteinGrams?: number; carbsGrams?: number; fatGrams?: number }): string {
    const f = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
    return [['P', x.proteinGrams], ['HC', x.carbsGrams], ['G', x.fatGrams]]
      .filter(([, v]) => v != null)
      .map(([k, v]) => `${k} ${f.format(Number(v))}`)
      .join(' · ');
  }

  lower(text: string): string {
    return lowerFirst(text);
  }

  diff(food: DietFood, alt: DietAlternative): { text: string; more: boolean } | null {
    return kcalDiff(food.calories, alt.calories);
  }

  // ── Recipes ─────────────────────────────────────────────────────────────

  /** Meals of the shown day with recipes, for the section above the meals. */
  readonly recipeMeals = computed((): DietMeal[] => (this.day()?.meals ?? []).filter((m) => m.recipes?.length));

  readonly recipeCount = computed(() => this.recipeMeals().reduce((n, m) => n + (m.recipes?.length ?? 0), 0));

  /** Recipes section unfolded (folded by default so the meals come first; remembered on this device). */
  readonly recipesOpen = signal(readFlag(RECIPES_OPEN_KEY));

  toggleRecipes(): void {
    const open = !this.recipesOpen();
    this.recipesOpen.set(open);
    try {
      localStorage.setItem(RECIPES_OPEN_KEY, open ? '1' : '0');
    } catch {
      // Storage blocked: it just won't be remembered.
    }
  }

  /** "420 kcal · 15 min" under a recipe card. */
  recipeLine(r: Recipe): string {
    return recipeMeta({ ...r, servings: 1 }).replace(' kcal/ración', ' kcal');
  }

  openRecipe(meal: DietMeal, recipe: Recipe, index: number): void {
    const n = meal.recipes?.length ?? 1;
    this.openedRecipe.set({ recipe, context: n > 1 ? `${meal.name} · opción ${index + 1} de ${n}` : meal.name });
  }

  openSwap(meal: DietMeal, food: DietFood, event: Event): void {
    // While a change of this food is on its way the button stays focusable (aria-busy), but does nothing.
    if (!food.alternatives.length || this.isSaving(`food-${food.id}`)) return;
    this.sheetOpener = event.currentTarget as HTMLElement;
    this.sheet.set({ meal, food });
    this.choice.set(food.alternatives[0].id);
    this.focusAfterRender('sw-alt-0');
  }

  closeSwap(): void {
    if (!this.sheet()) return;
    this.sheet.set(null);
    this.sheetOpener?.focus();
    this.sheetOpener = null;
  }

  chosen(): DietAlternative | null {
    const s = this.sheet();
    return s?.food.alternatives.find((a) => a.id === this.choice()) ?? null;
  }

  confirmSwap(): void {
    const s = this.sheet();
    const alt = this.chosen();
    if (!s || !alt) return;
    const foodId = s.food.id;
    this.sheet.set(null);
    this.sheetOpener = null;
    this.focusAfterRender(`undo-${foodId}`);
    this.save(`food-${foodId}`, { date: this.today(), foodId, alternativeId: alt.id },
      (log) => withSwap(log, foodId, alt.id), (log) => withSwap(log, foodId, null),
      'No se pudo guardar el cambio.');
  }

  undoSwap(food: DietFood): void {
    const key = `food-${food.id}`;
    if (this.isSaving(key)) return;
    const previous = this.swaps().get(food.id) ?? null;
    this.focusAfterRender(`alts-${food.id}`);
    this.save(key, { date: this.today(), foodId: food.id, alternativeId: null },
      (log) => withSwap(log, food.id, null), (log) => withSwap(log, food.id, previous),
      'No se pudo deshacer el cambio.');
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeSwap();
  }

  /** Keeps Tab inside the sheet while it is open. */
  trapFocus(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const box = event.currentTarget as HTMLElement;
    const items = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), input:checked, a[href]')];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // ── Saving ──────────────────────────────────────────────────────────────

  /**
   * Shows the change at once and sends it. When nothing else is on its way the server's log is taken
   * (it may have news from another phone); if it fails, only this change is undone.
   */
  private save(key: string, request: UpdateDietLogRequest, apply: (l: DietLog) => DietLog,
               revert: (l: DietLog) => DietLog, fallback: string): void {
    this.log.update(apply);
    this.saving.update((s) => new Set(s).add(key));
    const done = () => this.saving.update((s) => {
      const copy = new Set(s);
      copy.delete(key);
      return copy;
    });
    this.dietService.updateMyLog(request).subscribe({
      next: (log) => {
        done();
        // An answer for yesterday after midnight is left out.
        if (!this.saving().size && log.date === this.today()) this.log.set(log);
      },
      error: (err) => {
        done();
        if (request.date === this.today()) this.log.update(revert);
        this.notify.error(err, fallback);
      },
    });
  }

  private focusAfterRender(id: string): void {
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus(),
      { injector: this.injector },
    );
  }

  // ── PDF ─────────────────────────────────────────────────────────────────

  onPdf(): void {
    if (this.pdfLocked()) {
      this.pdfHint.update((v) => !v);
      return;
    }
    this.downloadPdf();
  }

  downloadPdf(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.dietService.downloadMyDietPdf().subscribe({
      next: (blob) => {
        saveBlob(blob, 'mi-dieta.pdf');
        this.downloading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.downloading.set(false);
        const fallback = err.status === 403 ? 'La exportación a PDF no está incluida en tu plan.' : 'No se pudo descargar el PDF.';
        // With responseType 'blob' the JSON error body arrives as a Blob: read it to show the server's message.
        if (err.error instanceof Blob) {
          err.error.text()
            .then((txt) => this.notify.error({ status: err.status, error: JSON.parse(txt) }, fallback))
            .catch(() => this.notify.error(fallback));
        } else {
          this.notify.error(err, fallback);
        }
      },
    });
  }
}

function minutesNow(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}
