import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { merge, of, Subject } from 'rxjs';
import { catchError, debounceTime, map, switchMap } from 'rxjs/operators';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AbstractControl, FormArray, FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { DietService } from '../../../core/services/diet.service';
import { CreateDietRequest } from '../../../shared/models/diet.model';
import { FoodService } from '../../../core/services/food.service';
import { Food, MacroCalcItem } from '../../../shared/models/food.model';
import { calculateMacros, normalizeName } from '../../../shared/utils/macros';

interface CalcSummary { calculated: number; total: number; missing: string[]; }
interface DayTotals { calories: number; protein: number; carbs: number; fat: number; }

@Component({
  selector: 'app-diet-form',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule, DecimalPipe],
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

  /** Catalog food (values per 100 g) linked to each food row, to recalculate its macros. */
  private readonly refs = new WeakMap<FormGroup, Food>();
  readonly refVersion = signal(0);

  // Autocomplete of the food name
  readonly suggestFor = signal<FormGroup | null>(null);
  readonly suggestions = signal<Food[]>([]);
  readonly suggestIndex = signal(-1);
  private readonly foodQuery = new Subject<{ fg: FormGroup; q: string }>();

  readonly calculating = signal(false);
  readonly calcSummary = signal<CalcSummary | null>(null);

  readonly editId = signal<number | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly activeDayIndex = signal(0);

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
    this.foodQuery.pipe(
      debounceTime(180),
      switchMap(({ fg, q }) => normalizeName(q).length < 2
        ? of({ fg, foods: [] as Food[] })
        : this.foodService.search(q, 8).pipe(
            map((foods) => ({ fg, foods })),
            catchError(() => of({ fg, foods: [] as Food[] })))),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ fg, foods }) => {
      if (this.suggestFor() !== fg) return;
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
          diet.days?.forEach(day => {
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
          this.loading.set(false);
          this.linkCatalogFoods();
        },
        error: () => { this.error.set('No se pudo cargar la dieta.'); this.loading.set(false); },
      });
    }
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

  // ── Food catalog / macros ─────────────────────────────────────────────

  refOf(fg: AbstractControl): Food | null {
    this.refVersion();
    return this.refs.get(fg as FormGroup) ?? null;
  }

  onFoodInput(fg: AbstractControl, event: Event): void {
    const group = fg as FormGroup;
    const q = (event.target as HTMLInputElement).value;
    const ref = this.refs.get(group);
    if (ref && normalizeName(ref.name) !== normalizeName(q)) {
      this.refs.delete(group);
      this.refVersion.update((v) => v + 1);
    }
    this.suggestFor.set(group);
    if (normalizeName(q).length < 2) this.suggestions.set([]);
    this.foodQuery.next({ fg: group, q });
  }

  onFoodKeydown(fg: AbstractControl, event: KeyboardEvent): void {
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
  }

  chooseFood(fg: AbstractControl, food: Food): void {
    const group = fg as FormGroup;
    this.refs.set(group, food);
    this.refVersion.update((v) => v + 1);
    const unit = (group.get('unit')?.value ?? '').trim();
    group.patchValue({ foodName: food.name, unit: unit || (food.unitGrams ? 'ud' : 'g') }, { emitEvent: false });
    this.recalc(group);
    this.closeSuggestions();
  }

  /** Macros of the row from its catalog food and quantity (no-op when they can't be calculated). */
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

  private allFoodGroups(): FormGroup[] {
    return this.days.controls.flatMap((d) => (d.get('meals') as FormArray).controls
      .flatMap((m) => (m.get('foods') as FormArray).controls as FormGroup[]));
  }

  private calcItems(groups: FormGroup[]): MacroCalcItem[] {
    return groups.map((g) => {
      const v = g.getRawValue();
      return { foodId: this.refs.get(g)?.id ?? null, foodName: v.foodName, quantity: v.quantity === '' ? null : v.quantity, unit: v.unit };
    });
  }

  /** When editing: links each row to its catalog food by name, without touching the saved values. */
  private linkCatalogFoods(): void {
    const groups = this.allFoodGroups();
    if (!groups.length) return;
    this.foodService.calculate(this.calcItems(groups)).subscribe({
      next: (res) => {
        res.items.forEach((r) => { if (r.food) this.refs.set(groups[r.index], r.food); });
        this.refVersion.update((v) => v + 1);
      },
      error: () => { /* the form works without the catalog */ },
    });
  }

  /** Fills the kcal and macros of every food found in the catalog. */
  calculateAll(): void {
    const groups = this.allFoodGroups();
    if (!groups.length) return;
    this.calculating.set(true);
    this.calcSummary.set(null);
    this.foodService.calculate(this.calcItems(groups)).subscribe({
      next: (res) => {
        const missing = new Set<string>();
        res.items.forEach((r) => {
          const g = groups[r.index];
          const name = (g.get('foodName')?.value ?? '').trim() || 'Sin nombre';
          if (r.food) this.refs.set(g, r.food);
          if (r.status === 'OK') {
            g.patchValue({ calories: r.calories, proteinGrams: r.protein, carbsGrams: r.carbs, fatGrams: r.fat }, { emitEvent: false });
          } else if (r.status === 'NOT_FOUND') missing.add(`${name} (no está en la base de alimentos)`);
          else if (r.status === 'NO_QUANTITY') missing.add(`${name} (sin cantidad)`);
          else missing.add(`${name} (unidad «${g.get('unit')?.value}» sin equivalencia en gramos)`);
        });
        this.refVersion.update((v) => v + 1);
        this.calcSummary.set({ calculated: res.calculated, total: groups.length, missing: [...missing] });
        this.calculating.set(false);
      },
      error: () => {
        this.error.set('No se han podido calcular los macros. Inténtalo de nuevo.');
        this.calculating.set(false);
      },
    });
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

  save(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    this.saving.set(true);
    this.error.set('');
    const request = this.buildRequest();
    const op = this.editId()
      ? this.dietService.update(this.editId()!, request)
      : this.dietService.create(request);
    op.subscribe({
      next: (d) => this.router.navigate(['/trainer/diets', d.id]),
      error: (err) => {
        this.error.set(err?.error?.message ?? 'Error al guardar la dieta.');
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
