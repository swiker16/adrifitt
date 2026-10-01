import { apiErrorMessage } from '../../../shared/utils/download';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { merge, of, Subject } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbstractControl, FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DietService } from '../../../core/services/diet.service';
import { CreateDietRequest, DietDay } from '../../../shared/models/diet.model';
import { DraftNotice } from '../../../shared/components/draft-notice';
import { autosaveForm, drafts } from '../../../shared/utils/drafts';
import { FoodService, OffFood } from '../../../core/services/food.service';
import { calculateMacros, per100From, Per100 } from '../../../shared/utils/macros';

interface DayTotals { calories: number; protein: number; carbs: number; fat: number; }

@Component({
  selector: 'app-diet-form',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule, DecimalPipe, DraftNotice],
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
   * Values per 100 g of each food row (from the Open Food Facts product chosen, or deduced from the macros it
   * already had), only kept in the form to recalculate when the quantity changes.
   */
  private readonly refs = new WeakMap<FormGroup, Per100>();
  readonly refVersion = signal(0);

  // Open Food Facts search for a food row (on Enter / magnifier, never while typing)
  readonly suggestFor = signal<FormGroup | null>(null);
  readonly suggestions = signal<OffFood[]>([]);
  readonly suggestIndex = signal(-1);
  readonly searching = signal(false);
  readonly searchError = signal('');
  readonly filling = signal(false);
  readonly fillSummary = signal<{ calculated: number; total: number; missing: string[] } | null>(null);
  private readonly foodQuery = new Subject<{ fg: FormGroup; q: string }>();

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
    // Only explicit searches: Open Food Facts limits searches per minute and asks not to use them as
    // autocomplete.
    this.foodQuery.pipe(
      switchMap(({ fg, q }) => {
        if (q.trim().length < 2) return of({ fg, foods: [] as OffFood[], error: '' });
        this.searching.set(true);
        return this.foodService.search(q.trim(), 8).pipe(
          map((foods) => ({ fg, foods, error: foods.length ? '' : 'Open Food Facts no tiene productos con tabla nutricional para eso.' })),
          catchError((err) => of({ fg, foods: [] as OffFood[], error: apiErrorMessage(err, 'No se ha podido buscar en Open Food Facts.') })));
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ fg, foods, error }) => {
      this.searching.set(false);
      if (this.suggestFor() !== fg) return;
      this.searchError.set(error);
      this.suggestions.set(foods);
      this.suggestIndex.set(foods.length ? 0 : -1);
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
                const foodFg = this.buildFood(food.foodName, food.quantity, food.unit,
                  food.calories, food.proteinGrams, food.carbsGrams, food.fatGrams, food.notes);
                const altsArr = foodFg.get('alternatives') as FormArray;
                food.alternatives?.forEach(alt => {
                  altsArr.push(this.buildAlt(alt.alternativeName, alt.quantity, alt.unit, alt.notes));
                });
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

  // ── Food search (Open Food Facts) / macros ───────────────────────────────────────

  hasRef(fg: AbstractControl): boolean {
    this.refVersion();
    return this.refs.has(fg as FormGroup);
  }

  /** Searches Open Food Facts for what is written in the row. */
  searchFood(fg: AbstractControl): void {
    const q = (fg.get('foodName')?.value ?? '').trim();
    if (q.length < 2) return;
    this.suggestFor.set(fg as FormGroup);
    this.suggestions.set([]);
    this.searchError.set('');
    this.foodQuery.next({ fg: fg as FormGroup, q });
  }

  onFoodKeydown(fg: AbstractControl, event: KeyboardEvent): void {
    if (event.key === 'Enter' && (this.suggestFor() !== fg || !this.suggestions().length)) {
      event.preventDefault();
      this.searchFood(fg);
      return;
    }
    if (this.suggestFor() !== fg || !this.suggestions().length) return;
    const n = this.suggestions().length;
    if (event.key === 'ArrowDown') { event.preventDefault(); this.suggestIndex.update((i) => (i + 1) % n); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); this.suggestIndex.update((i) => (i - 1 + n) % n); }
    else if (event.key === 'Enter') {
      const food = this.suggestions()[this.suggestIndex()];
      if (food) { event.preventDefault(); this.chooseFood(fg, food); }
    } else if (event.key === 'Escape') { this.closeSuggestions(); }
  }

  onFoodBlur(): void {
    // Let a tap on a suggestion land first.
    setTimeout(() => this.closeSuggestions(), 200);
  }

  closeSuggestions(): void {
    this.suggestFor.set(null);
    this.suggestions.set([]);
    this.suggestIndex.set(-1);
    this.searchError.set('');
  }

  /** Copies the product values into the row (its name can be changed afterwards). */
  chooseFood(fg: AbstractControl, food: OffFood): void {
    const group = fg as FormGroup;
    this.refs.set(group, { kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat });
    this.refVersion.update((v) => v + 1);
    const unit = (group.get('unit')?.value ?? '').trim();
    group.patchValue({ foodName: food.name.slice(0, 200), unit: unit || 'g' }, { emitEvent: false });
    this.recalc(group);
    this.closeSuggestions();
  }

  private allFoodGroups(): FormGroup[] {
    return this.days.controls.flatMap((d) => (d.get('meals') as FormArray).controls
      .flatMap((m) => (m.get('foods') as FormArray).controls as FormGroup[]));
  }

  private static hasMacros(fg: FormGroup): boolean {
    const v = fg.value;
    return [v.calories, v.proteinGrams, v.carbsGrams, v.fatGrams].some((x) => x !== null && x !== '' && x !== undefined);
  }

  /**
   * Asks Open Food Facts for the macros of every food without them (or all with `overwrite`) and
   * writes them in the form. `done` runs afterwards even if it fails (saving must not depend on it).
   */
  fillMacros(overwrite = false, done?: () => void): void {
    const groups = this.allFoodGroups().filter((g) => (g.value.foodName ?? '').trim() && (overwrite || !DietForm.hasMacros(g)));
    if (!groups.length) {
      if (!done) this.fillSummary.set({ calculated: this.allFoodGroups().length, total: this.allFoodGroups().length, missing: [] });
      done?.();
      return;
    }
    this.filling.set(true);
    this.fillSummary.set(null);
    const items = groups.map((g) => {
      const v = g.getRawValue();
      return { foodName: (v.foodName ?? '').trim(), quantity: v.quantity === '' || v.quantity == null ? null : +v.quantity, unit: v.unit || null };
    });
    this.foodService.macros(items).subscribe({
      next: (res) => {
        const missing = new Set<string>();
        res.items.forEach((r) => {
          const g = groups[r.index];
          const name = items[r.index].foodName;
          if (r.food) this.refs.set(g, { kcal: r.food.kcal, protein: r.food.protein, carbs: r.food.carbs, fat: r.food.fat, unitGrams: r.unitGrams });
          if (r.status === 'OK') {
            g.patchValue({ calories: r.calories, proteinGrams: r.protein, carbsGrams: r.carbs, fatGrams: r.fat }, { emitEvent: false });
          } else if (r.status === 'NOT_FOUND') missing.add(`${name} (no está en Open Food Facts)`);
          else if (r.status === 'NO_QUANTITY') missing.add(`${name} (sin cantidad)`);
          else missing.add(`${name} (pon la cantidad en gramos)`);
        });
        this.refVersion.update((v) => v + 1);
        const all = this.allFoodGroups();
        this.fillSummary.set({ calculated: all.filter((g) => DietForm.hasMacros(g)).length, total: all.length, missing: [...missing] });
        this.filling.set(false);
        done?.();
      },
      error: (err) => {
        this.filling.set(false);
        if (!done) this.error.set(apiErrorMessage(err, 'No se ha podido consultar Open Food Facts.'));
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

  /** Saves after asking Open Food Facts for the foods still without macros. */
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
            quantity: f.quantity ? +f.quantity : undefined,
            unit: f.unit || undefined,
            calories: f.calories ? +f.calories : undefined,
            proteinGrams: f.proteinGrams ? +f.proteinGrams : undefined,
            carbsGrams: f.carbsGrams ? +f.carbsGrams : undefined,
            fatGrams: f.fatGrams ? +f.fatGrams : undefined,
            notes: f.notes || undefined,
            orderIndex: fi,
            alternatives: f.alternatives?.filter((a: any) => a.alternativeName?.trim())
              .map((a: any, ai: number) => ({
                alternativeName: a.alternativeName,
                quantity: a.quantity ? +a.quantity : undefined,
                unit: a.unit || undefined,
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

  private buildFood(
    foodName = '', quantity?: number, unit?: string,
    calories?: number, proteinGrams?: number, carbsGrams?: number, fatGrams?: number, notes?: string
  ): FormGroup {
    const fg = this.fb.group({
      foodName: [foodName, [Validators.required, Validators.maxLength(200)]],
      quantity: [quantity ?? null],
      unit: [unit ?? ''],
      calories: [calories ?? null],
      proteinGrams: [proteinGrams ?? null],
      carbsGrams: [carbsGrams ?? null],
      fatGrams: [fatGrams ?? null],
      notes: [notes ?? ''],
      alternatives: this.fb.array([]),
    });
    const known = per100From({ calories, protein: proteinGrams, carbs: carbsGrams, fat: fatGrams }, quantity, unit);
    if (known) this.refs.set(fg, known);
    merge(fg.get('quantity')!.valueChanges, fg.get('unit')!.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recalc(fg));
    return fg;
  }

  private buildAlt(name = '', quantity?: number, unit?: string, notes?: string): FormGroup {
    return this.fb.group({
      alternativeName: [name, Validators.maxLength(200)],
      quantity: [quantity ?? null],
      unit: [unit ?? ''],
      notes: [notes ?? ''],
    });
  }
}
