import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { FoodService } from '../../../core/services/food.service';
import { Food, FoodProvider, FoodRequest } from '../../../shared/models/food.model';
import { normalizeName } from '../../../shared/utils/macros';

type Tab = 'catalog' | 'external';

/** Food catalog (macros per 100 g) used by the diet form: reference table, own foods, USDA and Open Food Facts. */
@Component({
  selector: 'app-trainer-foods',
  imports: [DecimalPipe, ReactiveFormsModule, MatIconModule],
  templateUrl: './trainer-foods.html',
  styleUrl: './trainer-foods.scss',
})
export class TrainerFoods {
  private readonly foodService = inject(FoodService);
  private readonly fb = inject(FormBuilder);

  readonly tab = signal<Tab>('catalog');

  // ── Catalog ──
  readonly foods = signal<Food[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly search = signal('');
  readonly category = signal('');
  readonly categories = computed(() => [...new Set(this.foods().map((f) => f.category).filter((c): c is string => !!c))].sort());
  readonly filtered = computed(() => {
    const q = normalizeName(this.search());
    const cat = this.category();
    return this.foods().filter((f) =>
      (!cat || f.category === cat) && (!q || normalizeName(`${f.name} ${f.brand ?? ''}`).includes(q)));
  });

  // ── External databases (USDA FoodData Central / Open Food Facts) ──
  readonly provider = signal<FoodProvider>('USDA');
  readonly extQuery = signal('');
  readonly extResults = signal<Food[] | null>(null);
  readonly extLoading = signal(false);
  readonly extError = signal('');
  readonly barcode = signal('');
  readonly importing = signal<string | null>(null);
  readonly flash = signal('');

  // ── Create / edit ──
  readonly editing = signal<Food | 'new' | null>(null);
  readonly saving = signal(false);
  readonly formError = signal('');
  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(200)]],
    brand: ['', Validators.maxLength(120)],
    category: ['', Validators.maxLength(60)],
    kcal: [null as number | null, [Validators.required, Validators.min(0), Validators.max(900)]],
    protein: [null as number | null, [Validators.required, Validators.min(0), Validators.max(100)]],
    carbs: [null as number | null, [Validators.required, Validators.min(0), Validators.max(100)]],
    fat: [null as number | null, [Validators.required, Validators.min(0), Validators.max(100)]],
    fiber: [null as number | null, [Validators.min(0), Validators.max(100)]],
    unitGrams: [null as number | null, [Validators.min(0.01), Validators.max(5000)]],
    barcode: ['', Validators.pattern(/^\d{6,32}$/)],
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    this.foodService.search('').subscribe({
      next: (list) => { this.foods.set(list); this.loading.set(false); },
      error: () => { this.loadError.set(true); this.loading.set(false); },
    });
  }

  sourceLabel(f: Food): string {
    switch (f.source) {
      case 'CUSTOM': return 'Tuyo';
      case 'USDA': return 'USDA';
      case 'OPEN_FOOD_FACTS': return 'Open Food Facts';
      default: return 'Referencia';
    }
  }

  // ── External databases ──────────────────────────────────────────────────

  setProvider(p: FoodProvider): void {
    if (this.provider() === p) return;
    this.provider.set(p);
    this.extResults.set(null);
    this.extError.set('');
    this.flash.set('');
  }

  searchExternal(): void {
    const q = this.extQuery().trim();
    if (q.length < 2) return;
    this.extLoading.set(true);
    this.extError.set('');
    this.flash.set('');
    this.foodService.searchExternal(q, this.provider()).subscribe({
      next: (list) => { this.extResults.set(list); this.extLoading.set(false); },
      error: (err) => {
        this.extResults.set(null);
        this.extError.set(err?.error?.message ?? 'No se ha podido hacer la búsqueda.');
        this.extLoading.set(false);
      },
    });
  }

  /** Barcode typed by hand (Open Food Facts). */
  importBarcode(): void {
    const code = this.barcode().trim();
    if (!/^\d{6,32}$/.test(code)) {
      this.extError.set('El código de barras son los números que hay bajo las barras (8 o 13 cifras normalmente).');
      return;
    }
    this.importFood('OPEN_FOOD_FACTS', code);
  }

  /**
   * Adds the food to the catalog. USDA names are in English, so the form opens right away to give it
   * the Spanish name used in the diets.
   */
  importFood(provider: FoodProvider, externalId: string | null | undefined): void {
    if (!externalId) return;
    this.importing.set(externalId);
    this.extError.set('');
    this.flash.set('');
    this.foodService.importExternal(provider, externalId).subscribe({
      next: (food) => {
        this.foods.update((list) => list.some((f) => f.id === food.id) ? list : [...list, food]);
        this.extResults.update((list) => list?.map((r) => r.externalId === food.externalId ? food : r) ?? null);
        this.barcode.set('');
        this.importing.set(null);
        if (provider === 'USDA') {
          this.flash.set(`«${food.name}» añadido. Ponle el nombre en español para encontrarlo al hacer las dietas.`);
          this.openEdit(food);
        } else {
          this.flash.set(`«${food.name}» está en tu base de alimentos. Ya puedes usarlo en las dietas.`);
        }
      },
      error: (err) => {
        this.extError.set(err?.error?.message ?? 'No se ha podido añadir el producto.');
        this.importing.set(null);
      },
    });
  }

  // ── Create / edit ───────────────────────────────────────────────────────

  openNew(): void {
    this.form.reset({ name: '', brand: '', category: '', barcode: '' });
    this.formError.set('');
    this.editing.set('new');
  }

  openEdit(f: Food): void {
    this.form.reset({
      name: f.name, brand: f.brand ?? '', category: f.category ?? '', kcal: f.kcal, protein: f.protein,
      carbs: f.carbs, fat: f.fat, fiber: f.fiber ?? null, unitGrams: f.unitGrams ?? null, barcode: f.barcode ?? '',
    });
    this.formError.set('');
    this.editing.set(f);
  }

  close(): void {
    this.editing.set(null);
  }

  /** kcal expected from the macros (4/4/9) to catch typos in the label values. */
  readonly kcalFromMacros = signal<number | null>(null);
  updateKcalHint(): void {
    const v = this.form.getRawValue();
    this.kcalFromMacros.set(v.protein != null && v.carbs != null && v.fat != null
      ? Math.round(4 * +v.protein + 4 * +v.carbs + 9 * +v.fat) : null);
  }

  save(): void {
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    const blank = (s: string | null | undefined) => (s ?? '').trim() || null;
    const request: FoodRequest = {
      name: v.name!.trim(), brand: blank(v.brand), category: blank(v.category),
      kcal: +v.kcal!, protein: +v.protein!, carbs: +v.carbs!, fat: +v.fat!,
      fiber: v.fiber == null ? null : +v.fiber, unitGrams: v.unitGrams == null ? null : +v.unitGrams, barcode: blank(v.barcode),
    };
    const current = this.editing();
    this.saving.set(true);
    this.formError.set('');
    const op = current && current !== 'new' && current.id
      ? this.foodService.update(current.id, request)
      : this.foodService.create(request);
    op.subscribe({
      next: (food) => {
        this.foods.update((list) => [...list.filter((f) => f.id !== food.id), food]
          .sort((a, b) => (a.category ?? '').localeCompare(b.category ?? '') || a.name.localeCompare(b.name)));
        this.saving.set(false);
        this.editing.set(null);
      },
      error: (err) => {
        this.formError.set(err?.error?.message === 'Validation failed' ? 'Revisa los valores marcados.' : err?.error?.message ?? 'No se ha podido guardar.');
        this.saving.set(false);
      },
    });
  }

  remove(f: Food): void {
    if (!f.id || !confirm(`¿Eliminar «${f.name}» de la base de alimentos? Las dietas que ya lo usan no cambian.`)) return;
    this.foodService.delete(f.id).subscribe({
      next: () => this.foods.update((list) => list.filter((x) => x.id !== f.id)),
      error: (err) => alert(err?.error?.message ?? 'No se ha podido eliminar.'),
    });
  }

  invalid(name: string): boolean {
    const c = this.form.get(name);
    return !!c && c.invalid && c.touched;
  }
}
