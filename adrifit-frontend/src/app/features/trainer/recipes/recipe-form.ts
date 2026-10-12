import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, Injector, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { AbstractControl, FormArray, FormBuilder, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { merge, startWith } from 'rxjs';
import { FoodProduct } from '../../../core/services/food.service';
import { NotifyService } from '../../../core/services/notify.service';
import { RecipeService } from '../../../core/services/recipe.service';
import { FoodCombobox } from '../../../shared/components/food-combobox';
import { SecureImg } from '../../../shared/components/secure-img';
import { RECIPE_CATEGORIES, Recipe, RecipeIngredient, RecipeRequest } from '../../../shared/models/recipe.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { compressImage, UnsupportedImageError } from '../../../shared/utils/image-compress';
import { calculateMacros, per100From, Per100, toGrams } from '../../../shared/utils/macros';
import { DecimalInput } from '../diets/decimal-input';

const notBlank = (c: AbstractControl) => (typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { required: true } : null);

function num(v: unknown): number | null {
  return v === '' || v === null || v === undefined || Number.isNaN(+v) ? null : +v;
}

/**
 * Recipe editor: name, meal, servings and time, the photo, the ingredients (searched in the food catalog,
 * kcal and macros calculated for the quantity, as in the diet editor) and the steps. The totals per
 * serving are what the client sees next to the recipe in "Mi dieta".
 */
@Component({
  selector: 'app-recipe-form',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, DecimalPipe, FoodCombobox, SecureImg, DecimalInput],
  templateUrl: './recipe-form.html',
  styleUrl: './recipe-form.scss',
})
export class RecipeForm {
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly recipes = inject(RecipeService);
  private readonly notify = inject(NotifyService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly categories = RECIPE_CATEGORIES;
  readonly id = signal<number | null>(null);
  readonly saved = signal<Recipe | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly attempted = signal(false);
  /** New photo chosen (uploaded on save), and its preview. */
  readonly photoFile = signal<File | null>(null);
  readonly photoPreview = signal<string | null>(null);
  /** The saved photo is removed on save. */
  readonly removePhoto = signal(false);
  readonly photoBusy = signal(false);

  readonly form = this.fb.group({
    name: ['', [Validators.required, notBlank, Validators.maxLength(200)]],
    category: ['', Validators.maxLength(50)],
    servings: [1 as number | null, [Validators.required, Validators.min(1), Validators.max(50)]],
    prepMinutes: [null as number | null, [Validators.min(0), Validators.max(1440)]],
    description: ['', Validators.maxLength(1000)],
    ingredients: this.fb.array<FormGroup>([]),
    steps: this.fb.array<FormControl<string | null>>([]),
  });

  /** Per-100 g values of each ingredient row (from the product picked, or deduced from its macros). */
  private readonly refs = new WeakMap<FormGroup, Per100>();
  private nextUid = 0;
  private readonly uids = new WeakMap<AbstractControl, string>();

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(null)));

  readonly totals = computed(() => {
    this.value();
    const t = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    for (const g of this.ingredients.controls) {
      const v = g.getRawValue();
      t.calories += num(v.calories) ?? 0;
      t.protein += num(v.proteinGrams) ?? 0;
      t.carbs += num(v.carbsGrams) ?? 0;
      t.fat += num(v.fatGrams) ?? 0;
    }
    const n = Math.max(1, num(this.form.controls.servings.value) ?? 1);
    return { total: t, perServing: { calories: t.calories / n, protein: t.protein / n, carbs: t.carbs / n, fat: t.fat / n }, servings: n };
  });

  readonly title = computed(() => (this.id() ? 'Editar receta' : 'Nueva receta'));
  readonly currentPhoto = computed(() => this.photoPreview() ?? (this.removePhoto() ? null : this.saved()?.photoUrl ?? null));

  constructor() {
    const raw = this.route.snapshot.paramMap.get('id');
    if (raw) {
      this.id.set(+raw);
      this.load(+raw);
    } else {
      this.addIngredient(false);
      this.addStep(false);
    }
    this.destroyRef.onDestroy(() => this.revokePreview());
  }

  get ingredients(): FormArray<FormGroup> {
    return this.form.controls.ingredients;
  }

  get steps(): FormArray<FormControl<string | null>> {
    return this.form.controls.steps;
  }

  uid(c: AbstractControl): string {
    let id = this.uids.get(c);
    if (!id) {
      id = 'rf' + this.nextUid++;
      this.uids.set(c, id);
    }
    return id;
  }

  g(c: AbstractControl): FormGroup {
    return c as FormGroup;
  }

  nameControl(c: AbstractControl): FormControl<string | null> {
    return c.get('foodName') as FormControl<string | null>;
  }

  invalid(c: AbstractControl | null | undefined): boolean {
    return !!c && c.invalid && (c.touched || this.attempted());
  }

  private load(id: number): void {
    this.loading.set(true);
    this.recipes.findById(id).subscribe({
      next: (r) => {
        this.fill(r);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo cargar la receta.'));
      },
    });
  }

  private fill(r: Recipe): void {
    this.saved.set(r);
    this.form.patchValue({
      name: r.name, category: r.category ?? '', servings: r.servings, prepMinutes: r.prepMinutes ?? null,
      description: r.description ?? '',
    });
    this.ingredients.clear();
    r.ingredients.forEach((i) => this.ingredients.push(this.buildIngredient(i)));
    if (!r.ingredients.length) this.ingredients.push(this.buildIngredient());
    this.steps.clear();
    r.steps.forEach((s) => this.steps.push(this.buildStep(s)));
    if (!r.steps.length) this.steps.push(this.buildStep());
    this.form.markAsPristine();
  }

  // ── Ingredients ─────────────────────────────────────────────────────────

  private buildIngredient(i: Partial<RecipeIngredient> = {}): FormGroup {
    const fg = this.fb.group({
      foodName: [i.foodName ?? '', [Validators.maxLength(200), notBlank]],
      brand: [i.brand ?? null],
      supermarket: [i.supermarket ?? null],
      quantity: [i.quantity ?? null],
      unit: this.fb.control(i.unit ?? 'g', { updateOn: 'blur', validators: Validators.maxLength(50) }),
      calories: [i.calories ?? null],
      proteinGrams: [i.proteinGrams ?? null],
      carbsGrams: [i.carbsGrams ?? null],
      fatGrams: [i.fatGrams ?? null],
    });
    const known = per100From({ calories: i.calories ?? 0, protein: i.proteinGrams ?? 0, carbs: i.carbsGrams ?? 0, fat: i.fatGrams ?? 0 },
      i.quantity, i.unit);
    if (known) this.refs.set(fg, known);
    merge(fg.get('quantity')!.valueChanges, fg.get('unit')!.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recalc(fg));
    // Macros typed by hand (e.g. from the label) become the reference for later quantity changes.
    merge(...['calories', 'proteinGrams', 'carbsGrams', 'fatGrams'].map((c) => fg.get(c)!.valueChanges))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.rebase(fg));
    return fg;
  }

  addIngredient(focus = true): void {
    const fg = this.buildIngredient();
    this.ingredients.push(fg);
    this.ingredients.markAsDirty();
    if (focus) this.focus(`#${this.uid(fg)}-name`);
  }

  removeIngredient(i: number): void {
    this.ingredients.removeAt(i);
    this.ingredients.markAsDirty();
    if (!this.ingredients.length) this.addIngredient(false);
  }

  /** A catalog product: its name and values, 100 g when no usable quantity is set, macros at once. */
  pick(fg: AbstractControl, p: FoodProduct): void {
    const group = fg as FormGroup;
    this.refs.set(group, { kcal: p.kcal, protein: p.protein, carbs: p.carbs, fat: p.fat });
    const v = group.getRawValue();
    const patch: Record<string, unknown> = {
      foodName: p.name.slice(0, 200),
      brand: p.brand ? p.brand.slice(0, 200) : null,
      supermarket: p.supermarket ? p.supermarket.split(',')[0].trim().slice(0, 200) : null,
    };
    const unit = (v.unit ?? '').trim();
    if (!unit || toGrams(1, unit) == null) {
      patch['unit'] = 'g';
      if (unit) patch['quantity'] = 100;
    }
    if (num(v.quantity) == null) patch['quantity'] = 100;
    group.patchValue(patch, { emitEvent: false });
    group.markAsDirty();
    this.recalc(group);
  }

  /** The name was changed by hand after picking a product: its brand and supermarket no longer apply. */
  typedName(fg: AbstractControl): void {
    const v = fg.value;
    if (v.brand || v.supermarket) fg.patchValue({ brand: null, supermarket: null }, { emitEvent: false });
  }

  /** "Hacendado · Mercadona" under a row picked from the catalog (only the trainer sees it). */
  origin(fg: AbstractControl): string {
    const v = fg.value;
    return [v.brand, v.supermarket].filter((x: string | null) => !!x).join(' · ');
  }

  private recalc(fg: FormGroup): void {
    const ref = this.refs.get(fg);
    if (!ref) return;
    const v = fg.getRawValue();
    const m = calculateMacros(ref, num(v.quantity), v.unit);
    if (!m) return;
    fg.patchValue({ calories: m.calories, proteinGrams: m.protein, carbsGrams: m.carbs, fatGrams: m.fat }, { emitEvent: false });
    this.form.updateValueAndValidity();
  }

  private rebase(fg: FormGroup): void {
    const v = fg.getRawValue();
    const known = per100From({ calories: num(v.calories) ?? 0, protein: num(v.proteinGrams) ?? 0, carbs: num(v.carbsGrams) ?? 0,
      fat: num(v.fatGrams) ?? 0 }, num(v.quantity), v.unit);
    if (known) this.refs.set(fg, known);
    else this.refs.delete(fg);
  }

  // ── Steps ───────────────────────────────────────────────────────────────

  private buildStep(text = ''): FormControl<string | null> {
    return this.fb.control(text, Validators.maxLength(1000));
  }

  addStep(focus = true): void {
    const c = this.buildStep();
    this.steps.push(c);
    this.steps.markAsDirty();
    if (focus) this.focus(`#${this.uid(c)}`);
  }

  removeStep(i: number): void {
    this.steps.removeAt(i);
    this.steps.markAsDirty();
    if (!this.steps.length) this.addStep(false);
  }

  moveStep(i: number, delta: number): void {
    const j = i + delta;
    if (j < 0 || j >= this.steps.length) return;
    const a = this.steps.at(i);
    this.steps.setControl(i, this.steps.at(j));
    this.steps.setControl(j, a);
    this.steps.markAsDirty();
    this.focus(`#${this.uid(a)}`);
  }

  /** Enter at the end of a step starts the next one (Shift+Enter is not needed: steps are one paragraph). */
  stepKey(event: KeyboardEvent, i: number): void {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    if (i === this.steps.length - 1) this.addStep();
    else this.focus(`#${this.uid(this.steps.at(i + 1))}`);
  }

  // ── Photo ───────────────────────────────────────────────────────────────

  async onPhoto(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.photoBusy.set(true);
    try {
      const small = await compressImage(file);
      this.revokePreview();
      this.photoFile.set(small);
      this.photoPreview.set(URL.createObjectURL(small));
      this.removePhoto.set(false);
      this.form.markAsDirty();
    } catch (e) {
      this.notify.error(e instanceof UnsupportedImageError ? 'Formato no soportado. Usa JPG, PNG o WEBP.' : 'No se pudo leer la imagen.');
    } finally {
      this.photoBusy.set(false);
    }
  }

  clearPhoto(): void {
    this.revokePreview();
    this.photoFile.set(null);
    this.removePhoto.set(!!this.saved()?.photoUrl);
    this.form.markAsDirty();
  }

  private revokePreview(): void {
    const url = this.photoPreview();
    if (url) URL.revokeObjectURL(url);
    this.photoPreview.set(null);
  }

  // ── Save ────────────────────────────────────────────────────────────────

  save(): void {
    if (this.saving() || this.loading()) return;
    this.pruneEmpty();
    if (this.form.invalid) {
      this.attempted.set(true);
      this.form.markAllAsTouched();
      this.error.set('Revisa los campos marcados.');
      this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>('.invalid, .bad input')?.focus());
      return;
    }
    this.saving.set(true);
    this.error.set('');
    const id = this.id();
    const request = this.request();
    (id ? this.recipes.update(id, request) : this.recipes.create(request)).subscribe({
      next: (res) => this.afterSave(res.recipe, res.missingMacros),
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo guardar la receta.'));
      },
    });
  }

  /** Then the photo (it needs the recipe saved). */
  private afterSave(recipe: Recipe, missing: string[]): void {
    const done = () => {
      this.saving.set(false);
      this.form.markAsPristine();
      if (missing.length) {
        this.notify.success(`Receta guardada. Sin kcal (ponlas a mano): ${missing.join(', ')}.`);
      } else {
        this.notify.success('Receta guardada.');
      }
      this.router.navigate(['/trainer/biblioteca/recetas']);
    };
    const file = this.photoFile();
    if (file) {
      this.recipes.uploadPhoto(recipe.id, file).subscribe({
        next: () => done(),
        error: (err) => {
          // The recipe is saved: stay in the editor of the saved recipe to try the photo again.
          this.saving.set(false);
          this.notify.error(err, 'La receta se ha guardado, pero no se pudo subir la foto.');
          if (!this.id()) this.router.navigate(['/trainer/recipes', recipe.id, 'edit'], { replaceUrl: true });
        },
      });
    } else if (this.removePhoto() && recipe.photoUrl) {
      this.recipes.deletePhoto(recipe.id).subscribe({ next: () => done(), error: () => done() });
    } else {
      done();
    }
  }

  /** Rows left empty don't count (a new recipe starts with one of each). */
  private pruneEmpty(): void {
    for (let i = this.ingredients.length - 1; i >= 0; i--) {
      const v = this.ingredients.at(i).getRawValue();
      if (!v.foodName?.trim() && num(v.quantity) == null && num(v.calories) == null) this.ingredients.removeAt(i);
    }
    for (let i = this.steps.length - 1; i >= 0; i--) {
      if (!this.steps.at(i).value?.trim()) this.steps.removeAt(i);
    }
    // Back to one empty row of each if everything was empty (the editor always shows where to write).
    if (!this.ingredients.length) this.ingredients.push(this.buildIngredient());
    if (!this.steps.length) this.steps.push(this.buildStep());
  }

  private request(): RecipeRequest {
    const v = this.form.getRawValue();
    return {
      name: (v.name ?? '').trim(),
      category: v.category?.trim() || null,
      servings: Math.max(1, Math.round(num(v.servings) ?? 1)),
      prepMinutes: num(v.prepMinutes) == null ? null : Math.round(num(v.prepMinutes)!),
      description: v.description?.trim() || null,
      steps: (v.steps ?? []).map((s) => (s ?? '').trim()).filter((s) => !!s),
      ingredients: this.ingredients.controls
        .map((g) => g.getRawValue())
        .filter((i) => i.foodName?.trim())
        .map((i) => ({
          foodName: i.foodName.trim(),
          brand: i.brand || null,
          supermarket: i.supermarket || null,
          quantity: num(i.quantity),
          unit: i.unit?.trim() || null,
          calories: num(i.calories),
          proteinGrams: num(i.proteinGrams),
          carbsGrams: num(i.carbsGrams),
          fatGrams: num(i.fatGrams),
        })),
    };
  }

  private afterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }

  private focus(selector: string): void {
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }
}
