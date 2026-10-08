import { apiErrorMessage } from '../../../shared/utils/download';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { merge } from 'rxjs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DietService } from '../../../core/services/diet.service';
import { CreateDietRequest, DietAlternative, DietDay, DietFood } from '../../../shared/models/diet.model';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { FoodCombobox } from '../../../shared/components/food-combobox';
import { autosaveForm, drafts } from '../../../shared/utils/drafts';
import { FoodProduct, FoodService, Supermarket } from '../../../core/services/food.service';
import { calculateMacros, per100From, Per100, toGrams } from '../../../shared/utils/macros';

interface DayTotals { calories: number; protein: number; carbs: number; fat: number; }
/** Name control of a food row or of an alternative row (the rest of the controls are the same). */
type NameKey = 'foodName' | 'alternativeName';

/** Supermarket chosen for the food search, remembered on the device. */
const SUPERMARKET_KEY = 'adrifit_food_super';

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
  return v === '' || v === null || v === undefined ? undefined : +v;
}

@Component({
  selector: 'app-diet-form',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule, DecimalPipe, DraftNotice, FoodCombobox],
  templateUrl: './diet-form.html',
  styleUrl: './diet-form.scss',
})
export class DietForm {
  private readonly fb = inject(FormBuilder);
  private readonly dietService = inject(DietService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly foodService = inject(FoodService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Values per 100 g of each food and alternative row (from the catalog product picked, or deduced from
   * the macros it already had), only kept in the form to recalculate when the quantity changes.
   */
  private readonly refs = new WeakMap<FormGroup, Per100>();
  /** Rows whose name, brand and values come from a product picked in the catalog. */
  private readonly pickedRows = new WeakSet<FormGroup>();
  readonly refVersion = signal(0);

  /** Food search filter: only products seen in this chain (null = all). */
  readonly supermarket = signal<string | null>(storedSupermarket());
  readonly supermarkets = signal<Supermarket[]>([]);

  readonly filling = signal(false);
  readonly fillSummary = signal<{ calculated: number; total: number; missing: string[] } | null>(null);

  readonly editId = signal<number | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly activeDayIndex = signal(0);
  /** When the form was recovered from a draft (notice with "Descartar"). */
  readonly draftAt = signal<number | null>(null);
  private readonly draftName = () => `diet-${this.editId() ?? 'new'}`;

  readonly form: FormGroup = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    description: ['', Validators.maxLength(2000)],
    objective: ['', Validators.maxLength(200)],
    days: this.fb.array([]),
  });

  get days(): FormArray { return this.form.get('days') as FormArray; }

  getMeals(dayIndex: number): FormArray {
    return this.days.at(dayIndex).get('meals') as FormArray;
  }

  getFoods(dayIndex: number, mealIndex: number): FormArray {
    return this.getMeals(dayIndex).at(mealIndex).get('foods') as FormArray;
  }

  getAlternatives(dayIndex: number, mealIndex: number, foodIndex: number): FormArray {
    return this.getFoods(dayIndex, mealIndex).at(foodIndex).get('alternatives') as FormArray;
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

    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.editId.set(+id);
      this.loading.set(true);
      this.dietService.findById(+id).subscribe({
        next: (diet) => {
          this.form.patchValue({ name: diet.name, description: diet.description ?? '', objective: diet.objective ?? '' });
          this.fillDays(diet.days ?? []);
          this.form.markAsPristine();
          this.restoreDraft();
          this.loading.set(false);
        },
        error: () => { this.error.set('No se pudo cargar la dieta.'); this.loading.set(false); },
      });
    } else {
      this.restoreDraft();
    }
    autosaveForm(this.form, this.draftName, this.destroyRef);
  }

  /** Days/meals/foods from the server or from a draft (the form value has the same shape). */
  private fillDays(days: DietDay[]): void {
    this.days.clear();
    days.forEach(day => {
      const dayFg = this.buildDay(day.name, day.dayNumber, day.notes);
      const mealsArr = dayFg.get('meals') as FormArray;
      day.meals?.forEach(meal => {
        const mealFg = this.buildMeal(meal.name, meal.time, meal.notes);
        const foodsArr = mealFg.get('foods') as FormArray;
        meal.foods?.forEach(food => {
          const foodFg = this.buildFood(food);
          const altsArr = foodFg.get('alternatives') as FormArray;
          food.alternatives?.forEach(alt => altsArr.push(this.buildAlt(alt)));
          foodsArr.push(foodFg);
        });
        mealsArr.push(mealFg);
      });
      this.days.push(dayFg);
    });
  }

  private restoreDraft(): void {
    // The form value has the same field names as DietDay/DietMeal/DietFood/DietAlternative.
    const d = drafts.load<{ name: string; description: string; objective: string; days: DietDay[] }>(this.draftName());
    if (!d) return;
    this.form.patchValue({ name: d.value.name, description: d.value.description, objective: d.value.objective });
    this.fillDays(d.value.days ?? []);
    this.activeDayIndex.set(0);
    this.form.markAsDirty();
    this.draftAt.set(d.savedAt);
  }

  discardDraft(): void {
    drafts.clear(this.draftName());
    this.draftAt.set(null);
    const id = this.editId();
    this.form.reset();
    this.days.clear();
    this.activeDayIndex.set(0);
    if (id) {
      this.loading.set(true);
      this.dietService.findById(id).subscribe({
        next: (diet) => {
          this.form.patchValue({ name: diet.name, description: diet.description ?? '', objective: diet.objective ?? '' });
          this.fillDays(diet.days ?? []);
          this.form.markAsPristine();
          this.loading.set(false);
        },
        error: () => { this.error.set('No se pudo cargar la dieta.'); this.loading.set(false); },
      });
    }
    this.form.markAsPristine();
  }

  addDay(): void {
    this.days.push(this.buildDay());
    this.activeDayIndex.set(this.days.length - 1);
  }

  removeDay(i: number): void {
    this.days.removeAt(i);
    const active = Math.min(this.activeDayIndex(), this.days.length - 1);
    this.activeDayIndex.set(Math.max(0, active));
  }

  addMeal(dayIndex: number): void {
    this.getMeals(dayIndex).push(this.buildMeal());
  }

  removeMeal(dayIndex: number, mealIndex: number): void {
    this.getMeals(dayIndex).removeAt(mealIndex);
  }

  addFood(dayIndex: number, mealIndex: number): void {
    this.getFoods(dayIndex, mealIndex).push(this.buildFood());
  }

  removeFood(dayIndex: number, mealIndex: number, foodIndex: number): void {
    this.getFoods(dayIndex, mealIndex).removeAt(foodIndex);
  }

  addAlternative(dayIndex: number, mealIndex: number, foodIndex: number): void {
    this.getAlternatives(dayIndex, mealIndex, foodIndex).push(this.buildAlt());
  }

  removeAlternative(dayIndex: number, mealIndex: number, foodIndex: number, altIndex: number): void {
    this.getAlternatives(dayIndex, mealIndex, foodIndex).removeAt(altIndex);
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

  /** Unique ids so each <label> points to its input ("f-0-1-2-qty", "a-0-1-2-0-qty"). */
  fid(di: number, mi: number, fi: number, part: string, ai?: number): string {
    return ai === undefined ? `f-${di}-${mi}-${fi}-${part}` : `a-${di}-${mi}-${fi}-${ai}-${part}`;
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
    this.refs.set(group, { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat });
    this.pickedRows.add(group);
    const v = group.getRawValue();
    const patch: Record<string, unknown> = {
      [key]: p.name.slice(0, 200),
      brand: p.brand ? p.brand.slice(0, 200) : null,
      supermarket: this.chainFor(p),
    };
    const unit = (v.unit ?? '').trim();
    if (!unit || toGrams(1, unit) == null) {
      // "2 ud" of a product without a known unit weight: grams, from 100.
      patch['unit'] = 'g';
      if (unit) patch['quantity'] = 100;
    }
    if (v.quantity === null || v.quantity === '' || v.quantity === undefined) patch['quantity'] = 100;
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
        for (const f of (m.get('foods') as FormArray).controls as FormGroup[]) {
          rows.push({ group: f, key: 'foodName' });
          for (const a of (f.get('alternatives') as FormArray).controls as FormGroup[]) {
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
    const all = this.macroRows();
    const rows = all.filter(({ group, key }) => (group.value[key] ?? '').trim() && (overwrite || !DietForm.hasMacros(group)));
    if (!rows.length) {
      if (!done) this.fillSummary.set({ calculated: all.length, total: all.length, missing: [] });
      done?.();
      return;
    }
    this.filling.set(true);
    this.fillSummary.set(null);
    const items = rows.map(({ group, key }) => {
      const v = group.getRawValue();
      return { foodName: (v[key] ?? '').trim(), quantity: num(v.quantity) ?? null, unit: v.unit || null };
    });
    this.foodService.macros(items).subscribe({
      next: (res) => {
        const missing = new Set<string>();
        res.items.forEach((r) => {
          const g = rows[r.index].group;
          const name = items[r.index].foodName;
          if (r.food) this.refs.set(g, { kcal: r.food.kcal, protein: r.food.protein, carbs: r.food.carbs, fat: r.food.fat, unitGrams: r.unitGrams });
          if (r.status === 'OK') {
            g.patchValue({ calories: r.calories, proteinGrams: r.protein, carbsGrams: r.carbs, fatGrams: r.fat }, { emitEvent: false });
          } else if (r.status === 'NOT_FOUND') missing.add(`${name} (no está en la base de alimentos)`);
          else if (r.status === 'NO_QUANTITY') missing.add(`${name} (sin cantidad)`);
          else missing.add(`${name} (pon la cantidad en gramos)`);
        });
        this.refVersion.update((v) => v + 1);
        const now = this.macroRows();
        this.fillSummary.set({ calculated: now.filter(({ group }) => DietForm.hasMacros(group)).length, total: now.length, missing: [...missing] });
        this.filling.set(false);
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
    const m = calculateMacros(ref, v.quantity === '' ? null : v.quantity, v.unit);
    if (m) {
      fg.patchValue({ calories: m.calories, proteinGrams: m.protein, carbsGrams: m.carbs, fatGrams: m.fat }, { emitEvent: false });
      this.refVersion.update((x) => x + 1);
    }
  }

  /** Kcal of a meal (main foods only: alternatives replace them). */
  mealKcal(di: number, mi: number): number {
    this.refVersion();
    return (this.getFoods(di, mi).controls as FormGroup[]).reduce((t, f) => t + (+f.value.calories || 0), 0);
  }

  dayTotals(di: number): DayTotals | null {
    this.refVersion();
    const t: DayTotals = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    let any = false;
    for (const m of this.getMeals(di).controls) {
      for (const f of (m.get('foods') as FormArray).controls) {
        const v = f.value;
        if (v.calories || v.proteinGrams || v.carbsGrams || v.fatGrams) any = true;
        t.calories += +v.calories || 0;
        t.protein += +v.proteinGrams || 0;
        t.carbs += +v.carbsGrams || 0;
        t.fat += +v.fatGrams || 0;
      }
    }
    return any ? t : null;
  }

  /** Saves after looking up in the food catalog the foods and alternatives still without macros. */
  save(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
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
    const v = this.form.value;
    return {
      name: v.name,
      description: v.description || undefined,
      objective: v.objective || undefined,
      days: v.days?.map((d: any, di: number) => ({
        name: d.name,
        dayNumber: d.dayNumber ? +d.dayNumber : di + 1,
        notes: d.notes || undefined,
        orderIndex: di,
        meals: d.meals?.map((m: any, mi: number) => ({
          name: m.name,
          time: m.time || undefined,
          notes: m.notes || undefined,
          orderIndex: mi,
          foods: m.foods?.map((f: any, fi: number) => ({
            foodName: f.foodName,
            brand: f.brand || undefined,
            supermarket: f.supermarket || undefined,
            quantity: f.quantity ? +f.quantity : undefined,
            unit: f.unit || undefined,
            calories: num(f.calories),
            proteinGrams: num(f.proteinGrams),
            carbsGrams: num(f.carbsGrams),
            fatGrams: num(f.fatGrams),
            notes: f.notes || undefined,
            orderIndex: fi,
            alternatives: f.alternatives?.filter((a: any) => a.alternativeName?.trim())
              .map((a: any, ai: number) => ({
                alternativeName: a.alternativeName,
                brand: a.brand || undefined,
                supermarket: a.supermarket || undefined,
                quantity: a.quantity ? +a.quantity : undefined,
                unit: a.unit || undefined,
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

  private buildDay(name = '', dayNumber?: number, notes?: string): FormGroup {
    return this.fb.group({
      name: [name, [Validators.required, Validators.maxLength(200)]],
      dayNumber: [dayNumber ?? null],
      notes: [notes ?? ''],
      meals: this.fb.array([]),
    });
  }

  private buildMeal(name = '', time?: string, notes?: string): FormGroup {
    return this.fb.group({
      name: [name, [Validators.required, Validators.maxLength(200)]],
      time: [time ?? ''],
      notes: [notes ?? ''],
      foods: this.fb.array([]),
    });
  }

  private buildFood(f: Partial<DietFood> = {}): FormGroup {
    const fg = this.fb.group({
      foodName: [f.foodName ?? '', [Validators.required, Validators.maxLength(200)]],
      // Product picked in the catalog (no input: shown under the name).
      brand: [f.brand ?? null],
      supermarket: [f.supermarket ?? null],
      quantity: [f.quantity ?? null],
      // On blur: while typing "lata" the "l" alone would be read as a litre and recalculate.
      unit: this.fb.control(f.unit ?? '', { updateOn: 'blur' }),
      calories: [f.calories ?? null],
      proteinGrams: [f.proteinGrams ?? null],
      carbsGrams: [f.carbsGrams ?? null],
      fatGrams: [f.fatGrams ?? null],
      notes: [f.notes ?? ''],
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
      unit: this.fb.control(a.unit ?? '', { updateOn: 'blur' }),
      calories: [a.calories ?? null],
      proteinGrams: [a.proteinGrams ?? null],
      carbsGrams: [a.carbsGrams ?? null],
      fatGrams: [a.fatGrams ?? null],
      notes: [a.notes ?? ''],
    });
    this.followQuantity(fg);
    return fg;
  }

  /** Food or alternative row: per-100 g values deduced from its macros, recalculated on quantity/unit changes. */
  private followQuantity(fg: FormGroup): void {
    const v = fg.getRawValue();
    const known = per100From({ calories: v.calories, protein: v.proteinGrams, carbs: v.carbsGrams, fat: v.fatGrams }, v.quantity, v.unit);
    if (known) this.refs.set(fg, known);
    merge(fg.get('quantity')!.valueChanges, fg.get('unit')!.valueChanges)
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
    const grams = toGrams(v.quantity === '' || v.quantity == null ? null : +v.quantity, v.unit, old?.unitGrams);
    if (grams == null) return;
    const n = (x: unknown) => (x === '' || x == null ? 0 : +x || 0);
    const m = { calories: n(v.calories), protein: n(v.proteinGrams), carbs: n(v.carbsGrams), fat: n(v.fatGrams) };
    if (!(m.calories || m.protein || m.carbs || m.fat)) {
      this.refs.delete(fg);
    } else {
      const k = 100 / grams;
      this.refs.set(fg, { kcal: m.calories * k, protein: m.protein * k, carbs: m.carbs * k, fat: m.fat * k, unitGrams: old?.unitGrams });
    }
    this.refVersion.update((x) => x + 1);
  }
}
