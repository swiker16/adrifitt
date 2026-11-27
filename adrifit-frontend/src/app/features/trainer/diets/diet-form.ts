import { apiErrorMessage } from '../../../shared/utils/download';
import {
  Component, DestroyRef, ElementRef, HostListener, Injector, NgZone, afterNextRender, computed, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { merge } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { CdkConnectedOverlay, ConnectedPosition } from '@angular/cdk/overlay';
import { DietService } from '../../../core/services/diet.service';
import { CreateDietRequest, DietAlternative, DietDay, DietFood, DietMeal } from '../../../shared/models/diet.model';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { FoodCombobox } from '../../../shared/components/food-combobox';
import { autosaveForm, drafts, savedAgo } from '../../../shared/utils/drafts';
import { FoodProduct, FoodService, Supermarket } from '../../../core/services/food.service';
import { calculateMacros, isCountedUnit, per100From, Per100, toGrams, unitGramsFromPackage } from '../../../shared/utils/macros';
import { DecimalInput } from './decimal-input';
import { RecipeService } from '../../../core/services/recipe.service';
import { RecipeSummary } from '../../../shared/models/recipe.model';
import { recipeMeta } from '../../../shared/utils/recipe-format';
import { PickerItem, TemplatePicker } from '../library/template-picker';
import { ConfirmService } from '../../../core/services/confirm.service';

export interface Totals { calories: number; protein: number; carbs: number; fat: number; }
/** A macro of the "Total del día" panel: bar against the day's target (or its share of the energy). */
export interface MacroBar {
  key: 'protein' | 'carbs' | 'fat';
  label: string;
  value: number;
  target: number | null;
  /** Width of the bar (%); the target mark sits at 80 % so going over it still shows. */
  width: number;
  mark: number | null;
  /** Grams over (+) or under (−) the target, rounded; null without target or when it matches. */
  diff: number | null;
  /** "+5" / "−15" (null when there is no difference to show). */
  diffText: string | null;
  /** Share of the day's energy (P×4, HC×4, G×9), %. */
  share: number;
}
/** Name control of a food row or of an alternative row (the rest of the controls are the same). */
type NameKey = 'foodName' | 'alternativeName';
/** "⋯" menu open: of a meal or of a food row. */
export interface MenuState { kind: 'meal' | 'food'; meal: AbstractControl; food?: AbstractControl; }
/** Entries of the "⋯" menus. */
export type MenuAction = 'notes' | 'alt' | 'alts' | 'unlink' | 'up' | 'down' | 'remove';

/** Supermarket chosen for the food search, remembered on the device. */
const SUPERMARKET_KEY = 'adrifit_food_super';
/** Two columns (editor + side panel) and the save buttons in the header. */
const WIDE = '(min-width: 1240px)';
const CHECK_FIELDS = 'Revisa los campos marcados en rojo.';
/** Where the target mark sits on the macro bars (room to show going over it). */
const TARGET_AT = 80;

function storedSupermarket(): string | null {
  try {
    return localStorage.getItem(SUPERMARKET_KEY) || null;
  } catch {
    return null;
  }
}

function chainKey(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/** '' / null → undefined; numbers (also 0) kept. */
function num(v: unknown): number | undefined {
  return v === '' || v === null || v === undefined || Number.isNaN(+v!) ? undefined : +v!;
}

function blank(v: unknown): boolean {
  return v === null || v === undefined || String(v).trim() === '';
}

/** Only spaces counts as empty (the server would reject it). */
const notBlank = (c: AbstractControl) => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);

/** Whole numbers (targets of the day). */
const integer = (c: AbstractControl) => (c.value == null || c.value === '' || Number.isInteger(+c.value) ? null : { integer: true });

@Component({
  selector: 'app-diet-form',
  imports: [
    RouterLink, ReactiveFormsModule, MatIconModule, DecimalPipe, DraftNotice, FoodCombobox, DecimalInput,
    CdkDropList, CdkDrag, CdkDragHandle, CdkConnectedOverlay, TemplatePicker,
  ],
  templateUrl: './diet-form.html',
  styleUrl: './diet-form.scss',
})
export class DietForm {
  private readonly fb = inject(FormBuilder);
  private readonly confirmer = inject(ConfirmService);
  private readonly dietService = inject(DietService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly foodService = inject(FoodService);
  private readonly recipeService = inject(RecipeService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private clock: ReturnType<typeof setTimeout> | undefined;

  /**
   * Values per 100 g of each food and alternative row (from the catalog product picked, or deduced from
   * the macros it already had), only kept in the form to recalculate when the quantity changes.
   */
  private readonly refs = new WeakMap<FormGroup, Per100>();
  /** Rows whose name, brand and values come from a product picked in the catalog. */
  private readonly pickedRows = new WeakSet<FormGroup>();
  readonly refVersion = signal(0);

  /** Units offered in the "Unidad" cells (any other text is fine too). */
  readonly units = ['g', 'ml', 'ud', 'cda', 'cdta', 'scoop', 'rebanada', 'kg', 'l'];

  /** Food search filter: only products seen in this chain (null = all). */
  readonly supermarket = signal<string | null>(storedSupermarket());
  readonly supermarkets = signal<Supermarket[]>([]);
  /** Products of the whole catalog (null until known). */
  readonly catalogSize = signal<number | null>(null);
  readonly chain = computed(() => {
    const chosen = this.supermarket();
    return chosen ? this.supermarkets().find((s) => chainKey(s.name) === chainKey(chosen)) ?? null : null;
  });

  readonly filling = signal(false);
  readonly fillSummary = signal<{ calculated: number; total: number; missing: string[] } | null>(null);

  readonly editId = signal<number | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  /** Set by a save with errors: from then on every error is shown, not only touched ones. */
  readonly attempted = signal(false);
  readonly activeDayIndex = signal(0);
  /** Objective and description (panel opened from the pencil). */
  /** Target of the day (inputs in the "Total del día" panel). */
  readonly targetsOpen = signal(false);
  readonly wide = signal(false);
  /** When the form was recovered from a draft (notice with "Descartar"). */
  readonly draftAt = signal<number | null>(null);
  /** Last time the draft was kept on this device (indicator in the header). */
  readonly draftSavedAt = signal<number | null>(null);
  /** The device didn't keep the draft (storage full or blocked). */
  readonly draftFailed = signal(false);
  private readonly now = signal(Date.now());
  private readonly draftName = () => `diet-${this.editId() ?? 'new'}`;

  /** The trainer's recipe book (chips of the suggested recipes and the picker). */
  readonly recipeBook = signal<RecipeSummary[]>([]);
  private readonly recipeById = computed(() => new Map(this.recipeBook().map((r) => [r.id, r])));
  /** Meal whose "Añadir receta" picker is open. */
  readonly recipePickerMeal = signal<AbstractControl | null>(null);
  readonly recipePickerItems = computed((): PickerItem[] => {
    const meal = this.recipePickerMeal();
    const taken = new Set<number>(meal ? this.recipeIdsOf(meal) : []);
    return this.recipeBook().filter((r) => !taken.has(r.id))
      .map((r) => ({ id: r.id, name: r.name, meta: [r.category, recipeMeta(r)].filter((x) => !!x).join(' · '), extra: r.category }));
  });

  /** "⋯" menu open and the button that opened it. */
  readonly menu = signal<MenuState | null>(null);
  readonly menuOrigin = signal<HTMLElement | null>(null);
  readonly menuPositions: ConnectedPosition[] = [
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  ];

  /** Meals unfolded, foods whose alternatives are shown, foods/meals whose notes are open. */
  private readonly openMeals = new WeakSet<AbstractControl>();
  private readonly openAlts = new WeakSet<AbstractControl>();
  private readonly notesOpen = new WeakSet<AbstractControl>();
  /** Last food row used in each meal ("⇄ Alternativa" adds there). */
  private readonly lastFood = new WeakMap<AbstractControl, AbstractControl>();
  /** Stable ids for labels and focus (rows move around: ids follow the control). */
  private readonly ids = new WeakMap<AbstractControl, number>();
  private nextId = 1;

  readonly form: FormGroup = this.fb.group({
    name: ['', [Validators.required, notBlank, Validators.maxLength(200)]],
    description: ['', Validators.maxLength(2000)],
    objective: ['', Validators.maxLength(200)],
    days: this.fb.array([]),
  });

  /** Header indicator: the draft kept on this device while editing. */
  readonly draftStatus = computed(() => {
    if (this.draftFailed()) {
      return { icon: 'cloud_off', tone: 'warn', text: 'Sin borrador: este navegador no deja guardarlo', short: 'Sin borrador', age: null, title: null };
    }
    const at = this.draftSavedAt();
    if (at) {
      const when = new Date(at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return {
        icon: 'cloud_done', tone: 'ok', text: 'Borrador guardado en este equipo', short: 'Borrador',
        age: savedAgo(at, this.now()), title: `Guardado en este equipo el ${when}. Se borra al guardar la dieta.`,
      };
    }
    return {
      icon: 'cloud_queue', tone: 'idle', age: null,
      text: this.editId() ? 'Sin cambios' : 'Borrador automático en este equipo',
      short: this.editId() ? 'Sin cambios' : 'Borrador automático',
      title: 'Lo que cambies se guarda solo en este equipo hasta que guardes la dieta.',
    };
  });

  get days(): FormArray { return this.form.get('days') as FormArray; }

  getMeals(dayIndex: number): FormArray {
    return this.days.at(dayIndex).get('meals') as FormArray;
  }

  foodsOf(meal: AbstractControl): FormArray {
    return meal.get('foods') as FormArray;
  }

  altsOf(food: AbstractControl): FormArray {
    return food.get('alternatives') as FormArray;
  }

  g(ctrl: AbstractControl): FormGroup {
    return ctrl as FormGroup;
  }

  constructor() {
    this.foodService.supermarkets().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => {
        this.supermarkets.set(list);
        const chosen = this.supermarket();
        if (chosen && !list.some((s) => chainKey(s.name) === chainKey(chosen))) this.setSupermarket(null);
      },
      // Without the list the search still works, on every supermarket (a remembered chain could not be
      // seen nor changed in the empty select, so it is dropped too).
      error: () => {
        this.supermarkets.set([]);
        this.setSupermarket(null);
      },
    });
    this.foodService.datasetInfo().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (info) => this.catalogSize.set(info.products),
      error: () => this.catalogSize.set(null),
    });

    this.recipeService.findAll().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (list) => this.recipeBook.set(list),
      // Without the book the saved suggestions still show (by the names the diet brought).
      error: () => this.recipeBook.set([]),
    });

    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      // Everything fixed: the "check the fields" message goes.
      if (this.error() === CHECK_FIELDS && this.form.valid) this.error.set('');
    });

    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.editId.set(+id);
      this.load(+id, true);
    } else if (!this.restoreDraft()) {
      this.addDay(false);
    }
    autosaveForm(this.form, this.draftName, this.destroyRef, (at) => {
      this.draftFailed.set(at === null);
      if (at !== null) {
        this.draftSavedAt.set(at);
        this.tick();
      }
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.clock));
    this.tick();
    this.watchWidth();
  }

  // ── Loading / drafts ────────────────────────────────────────────────────

  private load(id: number, withDraft: boolean): void {
    this.loading.set(true);
    this.dietService.findById(id).subscribe({
      next: (diet) => {
        this.form.patchValue({ name: diet.name, description: diet.description ?? '', objective: diet.objective ?? '' });
        this.fillDays(diet.days ?? []);
        this.form.markAsPristine();
        if (withDraft) this.restoreDraft();
        this.loading.set(false);
      },
      error: () => { this.error.set('No se pudo cargar la dieta.'); this.loading.set(false); },
    });
  }

  /** Days/meals/foods from the server or from a draft (the form value has the same shape). */
  private fillDays(days: DietDay[]): void {
    this.days.clear();
    days.forEach((day) => this.days.push(this.dayFrom(day)));
    this.activeDayIndex.set(0);
    // The first meal of each day starts unfolded; the rest, folded.
    for (const d of this.days.controls) {
      const first = (d.get('meals') as FormArray).at(0);
      if (first) this.openMeals.add(first);
    }
  }

  private dayFrom(day: Partial<DietDay>): FormGroup {
    const dayFg = this.buildDay(day);
    const mealsArr = dayFg.get('meals') as FormArray;
    (day.meals ?? []).forEach((meal) => {
      const mealFg = this.buildMeal(meal);
      const foodsArr = mealFg.get('foods') as FormArray;
      (meal.foods ?? []).forEach((food) => {
        const foodFg = this.buildFood(food);
        const altsArr = foodFg.get('alternatives') as FormArray;
        (food.alternatives ?? []).forEach((alt) => altsArr.push(this.buildAlt(alt)));
        foodsArr.push(foodFg);
      });
      mealsArr.push(mealFg);
    });
    return dayFg;
  }

  /** Unsaved changes from a previous visit (the form keeps saving them while you type). */
  private restoreDraft(): boolean {
    // The form value has the same field names as DietDay/DietMeal/DietFood/DietAlternative.
    const d = drafts.load<{ name: string; description: string; objective: string; days: DietDay[] }>(this.draftName());
    if (!d) return false;
    this.form.patchValue({ name: d.value.name, description: d.value.description, objective: d.value.objective });
    this.fillDays(d.value.days ?? []);
    this.form.markAsDirty();
    this.draftAt.set(d.savedAt);
    this.draftSavedAt.set(d.savedAt);
    return true;
  }

  discardDraft(): void {
    drafts.clear(this.draftName());
    this.draftAt.set(null);
    this.draftSavedAt.set(null);
    this.draftFailed.set(false);
    this.attempted.set(false);
    this.closeMenu();
    const id = this.editId();
    this.form.reset();
    this.days.clear();
    this.activeDayIndex.set(0);
    if (id) this.load(id, false);
    else this.addDay(false);
    this.form.markAsPristine();
  }

  /** "hace 4 s" keeps counting: every second for the first minute, then every 20 s (restarted on each save). */
  private tick(): void {
    clearTimeout(this.clock);
    if (document.visibilityState !== 'hidden') this.now.set(Date.now());
    const at = this.draftSavedAt();
    const delay = at && Date.now() - at < 60_000 ? 1000 : 20_000;
    this.zone.runOutsideAngular(() => (this.clock = setTimeout(() => this.zone.run(() => this.tick()), delay)));
  }

  private watchWidth(): void {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(WIDE);
    this.wide.set(mq.matches);
    const onChange = (e: MediaQueryListEvent) => this.wide.set(e.matches);
    mq.addEventListener?.('change', onChange);
    this.destroyRef.onDestroy(() => mq.removeEventListener?.('change', onChange));
  }

  // ── Header ──────────────────────────────────────────────────────────────

  saveLabel(): string {
    return this.filling() && this.saving() ? 'Calculando macros…' : this.saving() ? 'Guardando…' : 'Guardar dieta';
  }

  // ── Days ────────────────────────────────────────────────────────────────

  selectDay(i: number): void {
    if (i < 0 || i >= this.days.length) return;
    if (i !== this.activeDayIndex()) this.closeMenu();
    this.activeDayIndex.set(i);
  }

  /** Arrow keys, Home and End move between the day tabs. */
  onTabKey(event: KeyboardEvent, i: number): void {
    const n = this.days.length;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (i + 1) % n; break;
      case 'ArrowLeft': next = (i - 1 + n) % n; break;
      case 'Home': next = 0; break;
      case 'End': next = n - 1; break;
      default: return;
    }
    event.preventDefault();
    this.selectDay(next);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#day-tab-${next}`)?.focus());
  }

  /** A new day with one meal (unfolded, with an empty food row), shown and with its name to fill in. */
  addDay(focus = true): void {
    const day = this.buildDay();
    const meal = this.buildMeal();
    this.foodsOf(meal).push(this.buildFood());
    (day.get('meals') as FormArray).push(meal);
    this.openMeals.add(meal);
    this.days.push(day);
    this.selectDay(this.days.length - 1);
    if (focus) {
      this.days.markAsDirty();
      this.focus('#day-name');
    }
  }

  /** Copy of a day (meals, foods, alternatives, notes and target) right after it. */
  duplicateDay(i: number): void {
    const src = this.days.at(i) as FormGroup;
    const v = src.getRawValue() as DietDay;
    const name = `${(v.name ?? '').trim() || 'Día ' + (i + 1)} (copia)`.slice(0, 200);
    const copy = this.dayFrom({ ...v, name });
    this.copyRefs(src, copy);
    const meals = (copy.get('meals') as FormArray).controls;
    const srcMeals = (src.get('meals') as FormArray).controls;
    meals.forEach((m, mi) => { if (this.openMeals.has(srcMeals[mi])) this.openMeals.add(m); });
    this.days.insert(i + 1, copy);
    this.days.markAsDirty();
    this.selectDay(i + 1);
    this.focus('#day-name');
  }

  /** The per-100 g references and the catalog links of a copied day follow its rows. */
  private copyRefs(src: FormGroup, dst: FormGroup): void {
    const pairs: [FormGroup, FormGroup][] = [];
    const sm = (src.get('meals') as FormArray).controls;
    const dm = (dst.get('meals') as FormArray).controls;
    sm.forEach((m, mi) => {
      const sf = this.foodsOf(m).controls as FormGroup[];
      const df = this.foodsOf(dm[mi]).controls as FormGroup[];
      sf.forEach((f, fi) => {
        pairs.push([f, df[fi]]);
        const sa = this.altsOf(f).controls as FormGroup[];
        const da = this.altsOf(df[fi]).controls as FormGroup[];
        sa.forEach((a, ai) => pairs.push([a, da[ai]]));
        if (this.openAlts.has(f)) this.openAlts.add(df[fi]);
      });
    });
    for (const [a, b] of pairs) {
      if (!b) continue;
      const ref = this.refs.get(a);
      if (ref) this.refs.set(b, { ...ref });
      if (this.pickedRows.has(a)) this.pickedRows.add(b);
    }
  }

  async removeDay(i: number): Promise<void> {
    const day = this.days.at(i);
    const meals = (day.get('meals') as FormArray).controls;
    const foods = meals.reduce((n, m) => n + this.foodsOf(m).controls.filter((f) => !blank(f.value.foodName)).length, 0);
    if (foods > 0) {
      const name = (day.value.name ?? '').trim();
      const what = `el día ${i + 1}${name ? ' «' + name + '»' : ''}`;
      if (!await this.confirmer.ask(`¿Eliminar ${what} con ${meals.length === 1 ? 'su comida' : 'sus ' + meals.length + ' comidas'}?`)) return;
    }
    this.days.removeAt(i);
    this.days.markAsDirty();
    this.closeMenu();
    this.activeDayIndex.set(Math.min(Math.max(0, i - 1), Math.max(0, this.days.length - 1)));
    this.afterRender(() =>
      this.host.nativeElement.querySelector<HTMLElement>(this.days.length ? `#day-tab-${this.activeDayIndex()}` : '.empty-add')?.focus(),
    );
  }

  /** "Día 1 · Entreno" */
  dayLabel(i: number): string {
    const name = (this.days.at(i)?.value.name ?? '').trim();
    return `Día ${i + 1}${name ? ' · ' + name : ''}`;
  }

  dayInvalid(day: AbstractControl): boolean {
    return this.attempted() && day.invalid;
  }

  // ── Meals ───────────────────────────────────────────────────────────────

  isMealOpen(meal: AbstractControl): boolean {
    return this.openMeals.has(meal);
  }

  toggleMeal(meal: AbstractControl): void {
    if (this.openMeals.has(meal)) {
      this.openMeals.delete(meal);
      this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(meal)}-toggle`)?.focus());
    } else {
      this.openMeals.add(meal);
      this.afterRender(() => {
        const el = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(meal)}`);
        el?.querySelector<HTMLElement>('.mealh .fold')?.focus({ preventScroll: true });
        this.reveal(el, 'head');
      });
    }
  }

  addMeal(): void {
    const meal = this.buildMeal();
    this.foodsOf(meal).push(this.buildFood());
    this.getMeals(this.activeDayIndex()).push(meal);
    this.openMeals.add(meal);
    this.getMeals(this.activeDayIndex()).markAsDirty();
    this.afterRender(() => {
      const input = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(meal)}-name`);
      input?.focus({ preventScroll: true });
      this.reveal(input?.closest('.meal'), 'head');
    });
  }

  moveMeal(meal: AbstractControl, delta: number): void {
    const arr = this.getMeals(this.activeDayIndex());
    const i = arr.controls.indexOf(meal);
    this.swap(arr, i, i + delta);
    this.afterRender(() => this.reveal(this.host.nativeElement.querySelector(`#${this.uid(meal)}`), 'nearest'));
  }

  async removeMeal(meal: AbstractControl): Promise<void> {
    const arr = this.getMeals(this.activeDayIndex());
    const i = arr.controls.indexOf(meal);
    if (i < 0) return;
    const named = this.foodsOf(meal).controls.filter((f) => !blank(f.value.foodName)).length;
    if (named > 0) {
      const name = (meal.value.name ?? '').trim();
      if (!await this.confirmer.ask(`¿Eliminar ${name ? '«' + name + '»' : 'la comida'} y ${named === 1 ? 'su alimento' : 'sus ' + named + ' alimentos'}?`)) return;
    }
    arr.removeAt(i);
    arr.markAsDirty();
  }

  dropMeal(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const arr = this.getMeals(this.activeDayIndex());
    const meal = arr.at(event.previousIndex);
    arr.removeAt(event.previousIndex, { emitEvent: false });
    arr.insert(event.currentIndex, meal);
    arr.markAsDirty();
  }

  /** Totals of a meal (main foods only: the alternatives replace them) and how many foods it has. */
  mealTotals(meal: AbstractControl): Totals & { foods: number } {
    this.refVersion();
    const t = { calories: 0, protein: 0, carbs: 0, fat: 0, foods: 0 };
    for (const f of this.foodsOf(meal).controls) {
      const v = f.value;
      if (!blank(v.foodName)) t.foods++;
      t.calories += +v.calories || 0;
      t.protein += +v.proteinGrams || 0;
      t.carbs += +v.carbsGrams || 0;
      t.fat += +v.fatGrams || 0;
    }
    return t;
  }

  mealInvalid(meal: AbstractControl): boolean {
    return this.attempted() && meal.invalid;
  }

  // ── Foods and alternatives ──────────────────────────────────────────────

  addFood(meal: AbstractControl): void {
    const food = this.buildFood();
    this.foodsOf(meal).push(food);
    this.foodsOf(meal).markAsDirty();
    this.lastFood.set(meal, food);
    this.afterRender(() => {
      const input = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(food)}-name`);
      input?.focus({ preventScroll: true });
      this.reveal(input?.closest('.fi'), 'nearest');
    });
  }

  removeFood(meal: AbstractControl, food: AbstractControl): void {
    const arr = this.foodsOf(meal);
    const i = arr.controls.indexOf(food);
    if (i < 0) return;
    arr.removeAt(i);
    arr.markAsDirty();
    this.afterRender(() => {
      const rows = this.host.nativeElement.querySelectorAll<HTMLElement>(`#${this.uid(meal)} .fi .fr:not(.alt) .menu-btn`);
      (rows[Math.min(i, rows.length - 1)] ?? this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(meal)} .add-food`))?.focus();
    });
  }

  moveFood(meal: AbstractControl, food: AbstractControl, delta: number): void {
    const arr = this.foodsOf(meal);
    const i = arr.controls.indexOf(food);
    this.swap(arr, i, i + delta);
    this.afterRender(() => {
      const btn = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(food)} .menu-btn`);
      btn?.focus({ preventScroll: true });
      this.reveal(btn?.closest('.fi'), 'nearest');
    });
  }

  dropFood(meal: AbstractControl, event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const arr = this.foodsOf(meal);
    const food = arr.at(event.previousIndex);
    arr.removeAt(event.previousIndex, { emitEvent: false });
    arr.insert(event.currentIndex, food);
    arr.markAsDirty();
  }

  /** The row the trainer is on ("⇄ Alternativa" of the meal adds to it). */
  usedFood(meal: AbstractControl, food: AbstractControl): void {
    this.lastFood.set(meal, food);
  }

  addAlternative(food: AbstractControl): void {
    const alt = this.buildAlt();
    this.altsOf(food).push(alt);
    this.altsOf(food).markAsDirty();
    this.openAlts.add(food);
    this.afterRender(() => {
      const input = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(alt)}-name`);
      input?.focus({ preventScroll: true });
      this.reveal(input?.closest('.fr'), 'nearest');
    });
  }

  /** "⇄ Alternativa" under the meal: for the row last used, or the last one. */
  addAlternativeToMeal(meal: AbstractControl): void {
    const foods = this.foodsOf(meal).controls;
    const used = this.lastFood.get(meal);
    const food = used && foods.includes(used) ? used : foods[foods.length - 1];
    if (food) this.addAlternative(food);
  }

  removeAlternative(food: AbstractControl, alt: AbstractControl): void {
    const arr = this.altsOf(food);
    const i = arr.controls.indexOf(alt);
    if (i < 0) return;
    arr.removeAt(i);
    arr.markAsDirty();
    if (!arr.length) this.openAlts.delete(food);
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(food)} .menu-btn`)?.focus());
  }

  altsShown(food: AbstractControl): boolean {
    return this.openAlts.has(food) && this.altsOf(food).length > 0;
  }

  toggleAlts(food: AbstractControl): void {
    if (this.openAlts.has(food)) this.openAlts.delete(food);
    else this.openAlts.add(food);
  }

  /** "Patata cocida, Quinoa" */
  altNames(food: AbstractControl): string {
    return this.altsOf(food).controls.map((a) => (a.value.alternativeName ?? '').trim()).filter(Boolean).join(', ');
  }

  isNotesOpen(ctrl: AbstractControl): boolean {
    return this.notesOpen.has(ctrl);
  }

  toggleNotes(ctrl: AbstractControl): void {
    if (this.notesOpen.has(ctrl)) {
      this.notesOpen.delete(ctrl);
      return;
    }
    this.notesOpen.add(ctrl);
    this.afterRender(() => {
      const input = this.host.nativeElement.querySelector<HTMLElement>(`#${this.uid(ctrl)}-notes`);
      input?.focus({ preventScroll: true });
      this.reveal(input, 'nearest');
    });
  }

  /** The food or one of its alternatives has notes. */
  hasNotes(food: AbstractControl): boolean {
    return !blank(food.value.notes) || this.altsOf(food).controls.some((a) => !blank(a.value.notes));
  }

  rowInvalid(ctrl: AbstractControl | null | undefined): boolean {
    return !!ctrl && ctrl.invalid && (ctrl.touched || this.attempted());
  }

  // ── Food catalog (type-ahead) / macros ───────────────────────────────────

  setSupermarket(value: string | null): void {
    this.supermarket.set(value || null);
    try {
      if (value) localStorage.setItem(SUPERMARKET_KEY, value);
      else localStorage.removeItem(SUPERMARKET_KEY);
    } catch {
      // Storage blocked: the filter just isn't remembered.
    }
  }

  nameControl(fg: AbstractControl, key: NameKey): FormControl<string | null> {
    return fg.get(key) as FormControl<string | null>;
  }

  /** Stable id of a meal / food / alternative row ("r12"), for labels and focus. */
  uid(ctrl: AbstractControl): string {
    let n = this.ids.get(ctrl);
    if (n === undefined) {
      n = this.nextId++;
      this.ids.set(ctrl, n);
    }
    return `r${n}`;
  }

  /** "Cantidad · Copos de avena" (accessible names of the cells of a row). */
  cell(fg: AbstractControl, key: NameKey, what: string): string {
    const name = (fg.value[key] ?? '').trim();
    return name ? `${what} · ${name}` : what;
  }

  /** "Hacendado · Mercadona" under the name of a row picked from the catalog. */
  origin(fg: AbstractControl): string {
    const v = fg.value;
    return [v.brand, v.supermarket].filter((x: string | null) => !!x).join(' · ');
  }

  /**
   * A catalog product picked for a food or alternative row: its per-100 g values become the row's reference,
   * the name/brand/supermarket are copied, 100 g is proposed when there is no usable quantity, and the kcal
   * and macros are calculated at once (and again on every change of quantity or unit).
   */
  pick(fg: AbstractControl, key: NameKey, p: FoodProduct): void {
    const group = fg as FormGroup;
    this.refs.set(group, { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat, unitGrams: p.unitGrams ?? null });
    this.pickedRows.add(group);
    const v = group.getRawValue();
    const patch: Record<string, unknown> = {
      [key]: p.name.slice(0, 200),
      brand: p.brand ? p.brand.slice(0, 200) : null,
      supermarket: this.chainFor(p),
    };
    const unit = (v.unit ?? '').trim();
    if (isCountedUnit(unit)) {
      // "2 ud": kept. The weight of one unit comes from the catalog or the package ("4 x 125 g"), else the
      // trainer types it in the row ("1 ud = __ g").
      const suggested = p.unitGrams ?? unitGramsFromPackage(p.quantity);
      if (suggested && !(num(v.unitGrams)! > 0)) patch['unitGrams'] = suggested;
      if (v.quantity === null || v.quantity === '' || v.quantity === undefined) patch['quantity'] = 1;
    } else {
      if (!unit || toGrams(1, unit) == null) {
        // A unit that can't be converted ("lata", "puñado"): grams, from 100.
        patch['unit'] = 'g';
        if (unit) patch['quantity'] = 100;
      }
      if (v.quantity === null || v.quantity === '' || v.quantity === undefined) patch['quantity'] = 100;
    }
    group.patchValue(patch);
    group.markAsDirty();
    this.recalc(group);
    this.refVersion.update((x) => x + 1);
  }

  /** The name was changed by hand after picking a product: its brand, supermarket and values no longer apply. */
  typedName(fg: AbstractControl): void {
    const group = fg as FormGroup;
    const v = group.value;
    if (!this.pickedRows.has(group) && !v.brand && !v.supermarket) return;
    this.unlink(group);
  }

  /** Keeps the name and the macros as they are, without the product (brand, supermarket, recalculation). */
  unlink(fg: AbstractControl): void {
    const group = fg as FormGroup;
    this.refs.delete(group);
    this.pickedRows.delete(group);
    group.patchValue({ brand: null, supermarket: null });
    group.markAsDirty();
    this.refVersion.update((x) => x + 1);
  }

  /** The chain chosen in the filter when the product was seen there, else every chain it was seen in. */
  private chainFor(p: FoodProduct): string | null {
    if (!p.supermarket) return null;
    const chosen = this.supermarket();
    if (chosen) {
      const match = p.supermarket.split(',').map((s) => s.trim()).find((s) => chainKey(s) === chainKey(chosen));
      if (match) return match;
    }
    return p.supermarket.slice(0, 200);
  }

  /** Every food row and alternative row with a name, with the control that holds it. */
  private macroRows(): { group: FormGroup; key: NameKey }[] {
    const rows: { group: FormGroup; key: NameKey }[] = [];
    for (const d of this.days.controls) {
      for (const m of (d.get('meals') as FormArray).controls) {
        for (const f of this.foodsOf(m).controls as FormGroup[]) {
          if ((f.value.foodName ?? '').trim()) rows.push({ group: f, key: 'foodName' });
          for (const a of this.altsOf(f).controls as FormGroup[]) {
            if ((a.value.alternativeName ?? '').trim()) rows.push({ group: a, key: 'alternativeName' });
          }
        }
      }
    }
    return rows;
  }

  private static hasMacros(fg: FormGroup): boolean {
    const v = fg.value;
    return [v.calories, v.proteinGrams, v.carbsGrams, v.fatGrams].some((x) => x !== null && x !== '' && x !== undefined);
  }

  /**
   * Looks up in the food catalog the macros of every food and alternative without them (or all with
   * `overwrite`) and writes them in the form. `done` runs afterwards even if it fails (saving must not
   * depend on it).
   */
  fillMacros(overwrite = false, done?: () => void): void {
    if (this.filling()) return;
    const all = this.macroRows();
    const rows = all.filter(({ group }) => overwrite || !DietForm.hasMacros(group));
    if (!rows.length) {
      if (!done) this.fillSummary.set({ calculated: all.length, total: all.length, missing: [] });
      done?.();
      return;
    }
    this.filling.set(true);
    this.fillSummary.set(null);
    const items = rows.map(({ group, key }) => {
      const v = group.getRawValue();
      return { foodName: (v[key] ?? '').trim(), quantity: num(v.quantity) ?? null, unit: v.unit || null, unitGrams: DietForm.rowUnitGrams(group) };
    });
    this.foodService.macros(items).subscribe({
      next: (res) => {
        const missing = new Set<string>();
        let changed = false;
        res.items.forEach((r) => {
          const g = rows[r.index].group;
          const name = items[r.index].foodName;
          if (r.food) this.refs.set(g, { kcal: r.food.kcal, protein: r.food.protein, carbs: r.food.carbs, fat: r.food.fat, unitGrams: r.unitGrams });
          if (r.status === 'OK') {
            g.patchValue({ calories: r.calories, proteinGrams: r.protein, carbsGrams: r.carbs, fatGrams: r.fat }, { emitEvent: false });
            if (r.unitGrams && isCountedUnit(items[r.index].unit) && !DietForm.rowUnitGrams(g)) {
              g.patchValue({ unitGrams: r.unitGrams }, { emitEvent: false });
            }
            changed = true;
          } else if (r.status === 'NOT_FOUND') missing.add(`${name} (no está en la base de alimentos)`);
          else if (r.status === 'NO_QUANTITY') missing.add(`${name} (sin cantidad)`);
          else if (isCountedUnit(items[r.index].unit)) missing.add(`${name} (indica cuánto pesa 1 ${items[r.index].unit?.trim()})`);
          else missing.add(`${name} (pon la cantidad en gramos)`);
        });
        this.refVersion.update((v) => v + 1);
        const now = this.macroRows();
        this.fillSummary.set({ calculated: now.filter(({ group }) => DietForm.hasMacros(group)).length, total: now.length, missing: [...missing] });
        this.filling.set(false);
        // Keep the filled values in the draft too (our patches don't emit).
        if (changed && !done) {
          this.form.markAsDirty();
          this.form.updateValueAndValidity();
        }
        done?.();
      },
      error: (err) => {
        this.filling.set(false);
        if (!done) this.error.set(apiErrorMessage(err, 'No se han podido calcular los macros.'));
        done?.();
      },
    });
  }

  /** Macros of the row for its quantity (no-op when the unit is not a weight/volume). */
  private recalc(fg: FormGroup): void {
    const ref = this.refs.get(fg);
    if (!ref) return;
    const v = fg.getRawValue();
    const unitGrams = this.unitGramsOf(fg);
    if (isCountedUnit(v.unit) && unitGrams && !DietForm.rowUnitGrams(fg)) {
      // The catalog knew the unit weight: shown (and saved) in the row so the trainer can check it.
      fg.patchValue({ unitGrams }, { emitEvent: false });
    }
    const m = calculateMacros({ ...ref, unitGrams }, v.quantity === '' ? null : v.quantity, v.unit);
    if (m) {
      fg.patchValue({ calories: m.calories, proteinGrams: m.protein, carbsGrams: m.carbs, fatGrams: m.fat }, { emitEvent: false });
      this.refVersion.update((x) => x + 1);
    }
  }

  /** Weight of one unit typed in the row (null when empty or not a counted unit). */
  private static rowUnitGrams(fg: FormGroup): number | null {
    const v = fg.getRawValue();
    const g = num(v.unitGrams);
    return isCountedUnit(v.unit) && g && g > 0 ? g : null;
  }

  /** Weight of one unit for the calculations: the row's, else the catalog's. */
  private unitGramsOf(fg: FormGroup): number | null {
    return DietForm.rowUnitGrams(fg) ?? this.refs.get(fg)?.unitGrams ?? null;
  }

  /** "2 ud = 250 g" under a row with a counted unit, or null (template). */
  unitTotal(fg: AbstractControl): string | null {
    this.refVersion();
    const v = (fg as FormGroup).getRawValue();
    const g = DietForm.rowUnitGrams(fg as FormGroup);
    const q = num(v.quantity);
    if (!g || !q) return null;
    const n = (x: number) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(x);
    return `${n(q)} ${v.unit.trim()} = ${n(Math.round(q * g * 10) / 10)} g`;
  }

  isCounted(fg: AbstractControl): boolean {
    return isCountedUnit(fg.get('unit')?.value);
  }

  // ── Totals and target of the day ─────────────────────────────────────────

  dayTotals(di: number): Totals {
    this.refVersion();
    const t: Totals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    const day = this.days.at(di);
    if (!day) return t;
    for (const m of (day.get('meals') as FormArray).controls) {
      const mt = this.mealTotals(m);
      t.calories += mt.calories;
      t.protein += mt.protein;
      t.carbs += mt.carbs;
      t.fat += mt.fat;
    }
    return t;
  }

  /** "1.948 kcal · 4 comidas" under each day tab. */
  dayInfo(di: number): { kcal: number; meals: number } {
    return { kcal: this.dayTotals(di).calories, meals: this.getMeals(di).length };
  }

  target(di: number, key: 'targetKcal' | 'targetProteinG' | 'targetCarbsG' | 'targetFatG'): number | null {
    const v = this.days.at(di)?.value[key];
    return v === null || v === undefined || v === '' ? null : +v;
  }

  hasTargets(di: number): boolean {
    return (['targetKcal', 'targetProteinG', 'targetCarbsG', 'targetFatG'] as const).some((k) => this.target(di, k) !== null);
  }

  macroBars(di: number): MacroBar[] {
    const t = this.dayTotals(di);
    const energy = t.protein * 4 + t.carbs * 4 + t.fat * 9;
    const rows: [MacroBar['key'], string, number, number | null, number][] = [
      ['protein', 'Proteína', t.protein, this.target(di, 'targetProteinG'), 4],
      ['carbs', 'Hidratos', t.carbs, this.target(di, 'targetCarbsG'), 4],
      ['fat', 'Grasas', t.fat, this.target(di, 'targetFatG'), 9],
    ];
    return rows.map(([key, label, value, target, kcalPerGram]) => {
      const share = energy > 0 ? Math.round((value * kcalPerGram * 100) / energy) : 0;
      if (target === null) return { key, label, value, target, width: share, mark: null, diff: null, diffText: null, share };
      const width = target > 0 ? Math.min(100, (value * TARGET_AT) / target) : value > 0 ? 100 : 0;
      const diff = Math.round(value) - target;
      const diffText = diff === 0 ? null : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}`;
      return { key, label, value, target, width, mark: target > 0 ? TARGET_AT : 0, diff: diff === 0 ? null : diff, diffText, share };
    });
  }

  /** kcal of the target macros (P×4 + HC×4 + G×9), to propose when the kcal don't match. */
  targetMacroKcal(di: number): number | null {
    const p = this.target(di, 'targetProteinG');
    const c = this.target(di, 'targetCarbsG');
    const f = this.target(di, 'targetFatG');
    if (p === null || c === null || f === null) return null;
    const kcal = Math.round(p * 4 + c * 4 + f * 9);
    const set = this.target(di, 'targetKcal');
    return set !== null && Math.abs(set - kcal) <= 10 ? null : kcal;
  }

  useMacroKcal(di: number): void {
    const kcal = this.targetMacroKcal(di);
    const ctrl = this.days.at(di)?.get('targetKcal');
    if (kcal === null || !ctrl) return;
    ctrl.setValue(kcal);
    ctrl.markAsDirty();
  }

  toggleTargets(): void {
    this.targetsOpen.update((v) => !v);
    if (this.targetsOpen()) this.focus('#tg-kcal');
  }

  // ── "⋯" menus ────────────────────────────────────────────────────────────

  toggleMenu(state: MenuState, event: Event): void {
    event.stopPropagation();
    const open = this.menu();
    const same = open && open.kind === state.kind && open.meal === state.meal && open.food === state.food;
    if (same) {
      this.closeMenu(true);
      return;
    }
    this.menuOrigin.set(event.currentTarget as HTMLElement);
    this.menu.set(state);
    this.afterRender(() => document.querySelector<HTMLElement>('.dmenu button:not(:disabled)')?.focus());
  }

  isMenuOpen(kind: MenuState['kind'], meal: AbstractControl, food?: AbstractControl): boolean {
    const m = this.menu();
    return !!m && m.kind === kind && m.meal === meal && m.food === food;
  }

  closeMenu(returnFocus = false): void {
    if (!this.menu()) return;
    this.menu.set(null);
    if (returnFocus) this.menuOrigin()?.focus();
  }

  /** A click outside the menu closes it (not the button that opened it: that one toggles). */
  outsideMenu(event: MouseEvent): void {
    const origin = this.menuOrigin();
    if (origin && event.target instanceof Node && origin.contains(event.target)) return;
    this.closeMenu();
  }

  onMenuKey(event: KeyboardEvent): void {
    const items = [...document.querySelectorAll<HTMLElement>('.dmenu button:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.closeMenu(true);
        return;
      case 'Tab':
        this.closeMenu(true);
        event.preventDefault();
        return;
      case 'ArrowDown':
      case 'ArrowUp': {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        items[(i + step + items.length) % items.length]?.focus();
        return;
      }
      case 'Home':
      case 'End':
        event.preventDefault();
        (event.key === 'Home' ? items[0] : items[items.length - 1])?.focus();
        return;
    }
  }

  /** Runs a menu entry after closing the menu. */
  menuDo(fn: (m: MenuState) => void): void {
    const m = this.menu();
    if (!m) return;
    this.menu.set(null);
    fn(m);
  }

  /** An entry of the meal / food "⋯" menu. Entries that leave nothing to focus return it to the "⋯" button. */
  menuAct(action: MenuAction): void {
    this.menuDo((m) => {
      const target = m.kind === 'meal' ? m.meal : m.food!;
      switch (action) {
        case 'notes': this.toggleNotes(target); break;
        case 'alt': this.addAlternative(target); break;
        case 'alts': this.toggleAlts(target); this.menuOrigin()?.focus(); break;
        case 'unlink': this.unlink(target); this.menuOrigin()?.focus(); break;
        case 'up':
        case 'down': {
          const delta = action === 'up' ? -1 : 1;
          if (m.kind === 'meal') this.moveMeal(m.meal, delta);
          else this.moveFood(m.meal, target, delta);
          break;
        }
        case 'remove':
          if (m.kind === 'meal') {
            const origin = this.menuOrigin();
            void this.removeMeal(m.meal).then(() => {
              // Kept (the confirmation was cancelled): back to its button; removed: to "Añadir comida".
              if (this.getMeals(this.activeDayIndex()).controls.includes(m.meal)) origin?.focus();
              else this.focus('.add-meal');
            });
          } else {
            this.removeFood(m.meal, target);
          }
          break;
      }
    });
  }

  menuIndex(m: MenuState): { i: number; n: number } {
    const arr = m.kind === 'meal' ? this.getMeals(this.activeDayIndex()) : this.foodsOf(m.meal);
    const ctrl = m.kind === 'meal' ? m.meal : m.food!;
    return { i: arr.controls.indexOf(ctrl), n: arr.length };
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.menu()) this.closeMenu(true);
  }

  // ── Save ────────────────────────────────────────────────────────────────

  /** Food rows left completely empty (no name, quantity, macros, notes nor alternatives) are not saved. */
  private pruneEmptyRows(): void {
    for (const d of this.days.controls) {
      for (const m of (d.get('meals') as FormArray).controls) {
        const foods = this.foodsOf(m);
        for (let i = foods.length - 1; i >= 0; i--) {
          const v = foods.at(i).value;
          const empty = [v.foodName, v.quantity, v.unit, v.calories, v.proteinGrams, v.carbsGrams, v.fatGrams, v.notes].every(blank)
            && (v.alternatives ?? []).every((a: DietAlternative) => blank(a.alternativeName) && blank(a.notes));
          if (empty) foods.removeAt(i);
        }
      }
    }
  }

  /** Shows the first error: name, objective or description, or the day, the meal and the alternatives where it is. */
  private revealFirstError(): void {
    const basicsBad = ['name', 'objective', 'description'].some((k) => this.form.get(k)?.invalid);
    const di = this.days.controls.findIndex((d) => d.invalid);
    if (di >= 0 && !basicsBad) {
      this.selectDay(di);
      const day = this.days.at(di);
      if (['targetKcal', 'targetProteinG', 'targetCarbsG', 'targetFatG'].some((k) => day.get(k)?.invalid)) this.targetsOpen.set(true);
      for (const m of (day.get('meals') as FormArray).controls) {
        if (!m.invalid) continue;
        this.openMeals.add(m);
        for (const f of this.foodsOf(m).controls) {
          if (this.altsOf(f).invalid) this.openAlts.add(f);
          if (f.get('notes')?.invalid || this.altsOf(f).controls.some((a) => a.get('notes')?.invalid)) this.notesOpen.add(f);
        }
        if (m.get('notes')?.invalid) this.notesOpen.add(m);
      }
    }
    this.afterRender(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('.basics .invalid, .ed2 .invalid');
      this.reveal(el, 'center');
    });
  }

  /** Saves after looking up in the food catalog the foods and alternatives still without macros. */
  save(): void {
    if (this.saving() || this.loading()) return;
    this.pruneEmptyRows();
    if (this.form.invalid) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.error.set(CHECK_FIELDS);
      this.revealFirstError();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.fillMacros(false, () => this.persist());
  }

  private persist(): void {
    const request = this.buildRequest();
    const op = this.editId()
      ? this.dietService.update(this.editId()!, request)
      : this.dietService.create(request);
    op.subscribe({
      next: (d) => {
        drafts.clear(this.draftName());
        this.router.navigate(['/trainer/diets', d.id]);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Error al guardar la dieta.'));
        this.saving.set(false);
      },
    });
  }

  private buildRequest(): CreateDietRequest {
    const v = this.form.getRawValue();
    const whole = (x: unknown) => (num(x) === undefined ? undefined : Math.round(num(x)!));
    return {
      name: v.name.trim(),
      description: v.description || undefined,
      objective: v.objective || undefined,
      days: v.days?.map((d: any, di: number) => ({
        name: d.name.trim(),
        // The number of the tab: what the detail, the client and the PDF show as "Día N".
        dayNumber: di + 1,
        notes: d.notes || undefined,
        orderIndex: di,
        targetKcal: whole(d.targetKcal),
        targetProteinG: whole(d.targetProteinG),
        targetCarbsG: whole(d.targetCarbsG),
        targetFatG: whole(d.targetFatG),
        meals: d.meals?.map((m: any, mi: number) => ({
          name: m.name.trim(),
          time: m.time || undefined,
          notes: m.notes || undefined,
          orderIndex: mi,
          recipeIds: m.recipeIds ?? [],
          foods: m.foods?.map((f: any, fi: number) => ({
            foodName: f.foodName.trim(),
            brand: f.brand || undefined,
            supermarket: f.supermarket || undefined,
            quantity: num(f.quantity) ? +f.quantity : undefined,
            unit: f.unit || undefined,
            unitGrams: isCountedUnit(f.unit) && num(f.unitGrams) ? +f.unitGrams : undefined,
            calories: num(f.calories),
            proteinGrams: num(f.proteinGrams),
            carbsGrams: num(f.carbsGrams),
            fatGrams: num(f.fatGrams),
            notes: f.notes || undefined,
            orderIndex: fi,
            alternatives: f.alternatives?.filter((a: any) => a.alternativeName?.trim())
              .map((a: any, ai: number) => ({
                alternativeName: a.alternativeName.trim(),
                brand: a.brand || undefined,
                supermarket: a.supermarket || undefined,
                quantity: num(a.quantity) ? +a.quantity : undefined,
                unit: a.unit || undefined,
                unitGrams: isCountedUnit(a.unit) && num(a.unitGrams) ? +a.unitGrams : undefined,
                calories: num(a.calories),
                proteinGrams: num(a.proteinGrams),
                carbsGrams: num(a.carbsGrams),
                fatGrams: num(a.fatGrams),
                notes: a.notes || undefined,
                orderIndex: ai,
              })),
          })),
        })),
      })),
    };
  }

  // ── Suggested recipes ───────────────────────────────────────────────────

  /** Names of the recipes the diet came with (shown even if the book can't be loaded). */
  private readonly recipeNames = new Map<number, string>();

  recipeIdsOf(meal: AbstractControl): number[] {
    return (meal.get('recipeIds')?.value as number[] | null) ?? [];
  }

  /** Chips of a meal: name and "420 kcal/ración · 15 min" (deleted recipes are dropped on save by the server). */
  mealRecipes(meal: AbstractControl): { id: number; name: string; meta: string }[] {
    const book = this.recipeById();
    return this.recipeIdsOf(meal).map((id) => {
      const r = book.get(id);
      return { id, name: r?.name ?? this.recipeNames.get(id) ?? 'Receta', meta: r ? recipeMeta(r) : '' };
    });
  }

  openRecipePicker(meal: AbstractControl): void {
    this.recipePickerMeal.set(meal);
  }

  addRecipe(id: number): void {
    const meal = this.recipePickerMeal();
    this.recipePickerMeal.set(null);
    if (!meal) return;
    const ids = this.recipeIdsOf(meal);
    if (ids.includes(id)) return;
    meal.get('recipeIds')!.setValue([...ids, id]);
    meal.markAsDirty();
  }

  removeRecipe(meal: AbstractControl, id: number): void {
    meal.get('recipeIds')!.setValue(this.recipeIdsOf(meal).filter((x) => x !== id));
    meal.markAsDirty();
  }

  // ── Form groups ─────────────────────────────────────────────────────────

  private buildDay(d: Partial<DietDay> = {}): FormGroup {
    const target = (max: number) => [null as number | null, [Validators.min(0), Validators.max(max), integer]];
    const fg = this.fb.group({
      name: [d.name ?? '', [Validators.required, notBlank, Validators.maxLength(200)]],
      dayNumber: [d.dayNumber ?? null],
      notes: [d.notes ?? '', Validators.maxLength(1000)],
      targetKcal: target(20000),
      targetProteinG: target(2000),
      targetCarbsG: target(2000),
      targetFatG: target(2000),
      meals: this.fb.array([]),
    });
    fg.patchValue({
      targetKcal: d.targetKcal ?? null, targetProteinG: d.targetProteinG ?? null,
      targetCarbsG: d.targetCarbsG ?? null, targetFatG: d.targetFatG ?? null,
    });
    return fg;
  }

  /** A meal from the server (its `recipes`) or from a draft / copy (its `recipeIds`). */
  private buildMeal(m: Partial<DietMeal> & { recipeIds?: number[] } = {}): FormGroup {
    m.recipes?.forEach((r) => this.recipeNames.set(r.id, r.name));
    return this.fb.group({
      name: [m.name ?? '', [Validators.required, notBlank, Validators.maxLength(200)]],
      time: [m.time ?? '', Validators.maxLength(50)],
      notes: [m.notes ?? '', Validators.maxLength(1000)],
      foods: this.fb.array([]),
      recipeIds: [m.recipeIds ?? m.recipes?.map((r) => r.id) ?? []],
    });
  }

  private buildFood(f: Partial<DietFood> = {}): FormGroup {
    const fg = this.fb.group({
      foodName: [f.foodName ?? '', [Validators.required, notBlank, Validators.maxLength(200)]],
      // Product picked in the catalog (no input: shown under the name).
      brand: [f.brand ?? null],
      supermarket: [f.supermarket ?? null],
      quantity: [f.quantity ?? null],
      // On blur: while typing "lata" the "l" alone would be read as a litre and recalculate.
      unit: this.fb.control(f.unit ?? '', { updateOn: 'blur', validators: Validators.maxLength(50) }),
      // Weight of one unit for "ud", "rebanada"…: what turns "2 ud" into grams, kcal and macros.
      unitGrams: [f.unitGrams ?? null, [Validators.min(0.1), Validators.max(5000)]],
      calories: [f.calories ?? null],
      proteinGrams: [f.proteinGrams ?? null],
      carbsGrams: [f.carbsGrams ?? null],
      fatGrams: [f.fatGrams ?? null],
      notes: [f.notes ?? '', Validators.maxLength(500)],
      alternatives: this.fb.array([]),
    });
    this.followQuantity(fg);
    return fg;
  }

  private buildAlt(a: Partial<DietAlternative> = {}): FormGroup {
    const fg = this.fb.group({
      alternativeName: [a.alternativeName ?? '', Validators.maxLength(200)],
      brand: [a.brand ?? null],
      supermarket: [a.supermarket ?? null],
      quantity: [a.quantity ?? null],
      unit: this.fb.control(a.unit ?? '', { updateOn: 'blur', validators: Validators.maxLength(50) }),
      unitGrams: [a.unitGrams ?? null, [Validators.min(0.1), Validators.max(5000)]],
      calories: [a.calories ?? null],
      proteinGrams: [a.proteinGrams ?? null],
      carbsGrams: [a.carbsGrams ?? null],
      fatGrams: [a.fatGrams ?? null],
      notes: [a.notes ?? '', Validators.maxLength(500)],
    });
    this.followQuantity(fg);
    return fg;
  }

  /** Food or alternative row: per-100 g values deduced from its macros, recalculated on quantity/unit changes. */
  private followQuantity(fg: FormGroup): void {
    const v = fg.getRawValue();
    const known = per100From({ calories: v.calories, protein: v.proteinGrams, carbs: v.carbsGrams, fat: v.fatGrams },
      v.quantity, v.unit, DietForm.rowUnitGrams(fg));
    if (known) this.refs.set(fg, known);
    merge(fg.get('quantity')!.valueChanges, fg.get('unit')!.valueChanges, fg.get('unitGrams')!.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recalc(fg));
    // Our own patches don't emit: these are the trainer's corrections (e.g. from the package label),
    // which become the new per-100 g reference so a later quantity change keeps them in proportion.
    merge(...['calories', 'proteinGrams', 'carbsGrams', 'fatGrams'].map((c) => fg.get(c)!.valueChanges))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.rebase(fg));
  }

  /** Per-100 g reference from the macros as they are now typed (kept when the quantity can't be converted). */
  private rebase(fg: FormGroup): void {
    const v = fg.getRawValue();
    const old = this.refs.get(fg);
    const unitGrams = this.unitGramsOf(fg);
    const grams = toGrams(v.quantity === '' || v.quantity == null ? null : +v.quantity, v.unit, unitGrams);
    if (grams == null) {
      this.refVersion.update((x) => x + 1);
      return;
    }
    const n = (x: unknown) => (x === '' || x == null ? 0 : +x || 0);
    const m = { calories: n(v.calories), protein: n(v.proteinGrams), carbs: n(v.carbsGrams), fat: n(v.fatGrams) };
    if (!(m.calories || m.protein || m.carbs || m.fat)) {
      this.refs.delete(fg);
    } else {
      const k = 100 / grams;
      this.refs.set(fg, { kcal: m.calories * k, protein: m.protein * k, carbs: m.carbs * k, fat: m.fat * k, unitGrams: unitGrams ?? old?.unitGrams });
    }
    this.refVersion.update((x) => x + 1);
  }

  private swap(arr: FormArray, i: number, j: number): void {
    if (i < 0 || j < 0 || j >= arr.length) return;
    const a = arr.at(i);
    const b = arr.at(j);
    arr.setControl(i, b);
    arr.setControl(j, a);
    arr.markAsDirty();
  }

  // ── Focus and scroll ────────────────────────────────────────────────────

  /** Runs once the view shows the last change (focus and scroll need the new elements). */
  private afterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }

  private focus(selector: string): void {
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }

  /**
   * Scrolls the closest box that really scrolls (the meal list on computers, the page on phones) to show
   * `el`. Not scrollIntoView: it also scrolls the app frame (overflow hidden) and moves the whole app.
   * 'head' only scrolls when the top of `el` is out of view or near the bottom.
   */
  private reveal(el: Element | null | undefined, where: 'head' | 'nearest' | 'center'): void {
    if (!el) return;
    let box = el.parentElement;
    while (box && box !== document.body) {
      const oy = getComputedStyle(box).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
      box = box.parentElement;
    }
    if (!box || box === document.body) return;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    const top = b.top + 12;
    // The save bar covers the bottom of the page on phones and tablets.
    const bottom = b.bottom - (box.classList.contains('scroll') ? 12 : 90);
    let delta = 0;
    if (where === 'center') delta = r.top + r.height / 2 - (b.top + b.bottom) / 2;
    else if (r.top < top) delta = r.top - top;
    else if (where === 'head' && r.top > bottom - 160) delta = r.top - top;
    else if (where === 'nearest' && r.bottom > bottom) delta = Math.min(r.bottom - bottom, r.top - top);
    if (Math.abs(delta) > 1) box.scrollBy({ top: delta, behavior: 'smooth' });
  }
}
