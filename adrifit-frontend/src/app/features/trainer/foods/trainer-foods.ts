import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Subject, debounceTime, distinctUntilChanged, switchMap, catchError, of, tap } from 'rxjs';
import { FoodProduct, FoodService, InventoryPage, InventorySource, Supermarket } from '../../../core/services/food.service';
import { NotifyService } from '../../../core/services/notify.service';
import { LibraryTabs } from '../library/library-tabs';
import { EditableFood, FoodDialog } from './food-dialog';
import { ConfirmService } from '../../../core/services/confirm.service';

const PAGE_SIZE = 24;

/** `version` changes to ask the same filters again (after a save or a delete). */
interface Query { q: string; source: InventorySource; supermarket: string | null; page: number; version: number; }

/** "183.238" (Spanish thousands separator, also with four digits). */
const thousands = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Library › Alimentos: the inventory of every food the diet editor can use. The trainer's own foods
 * (marked «Tuyo», which he can edit or delete) come first, then the Open Food Facts catalog, page by page.
 * A catalog product with a wrong label can be corrected: his version (marked «Corregido») replaces it in
 * the inventory and the diet editor's search until he restores the original; the catalog is never changed.
 * A product can also be copied as a new food of his (the original stays). Diets copy
 * the values when a food is picked, so editing or deleting one here never changes a diet already written.
 */
@Component({
  selector: 'app-trainer-foods',
  imports: [MatIconModule, DecimalPipe, LibraryTabs, FoodDialog],
  templateUrl: './trainer-foods.html',
  styleUrl: './trainer-foods.scss',
})
export class TrainerFoods {
  private readonly foodService = inject(FoodService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);

  readonly sources: { key: InventorySource; label: string }[] = [
    { key: 'all', label: 'Todos' },
    { key: 'mine', label: 'Tuyos' },
    { key: 'off', label: 'Open Food Facts' },
  ];

  readonly search = signal('');
  readonly source = signal<InventorySource>('all');
  readonly supermarket = signal<string | null>(null);
  readonly page = signal(0);

  readonly result = signal<InventoryPage | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly chains = signal<Supermarket[]>([]);
  /** Own food being deleted (its row is dimmed). */
  readonly busyId = signal<number | null>(null);
  /** The dialog: an empty new food, a food to edit (id 0 = prefilled new one), or closed. */
  readonly editing = signal<EditableFood | 'new' | null>(null);

  readonly items = computed(() => this.result()?.items ?? []);
  readonly total = computed(() => this.result()?.total ?? 0);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / PAGE_SIZE)));
  /** "1–24 de 183.240". */
  readonly range = computed(() => {
    const t = this.total();
    if (!t) return '';
    const from = this.page() * PAGE_SIZE + 1;
    return `${thousands(from)}–${thousands(Math.min(t, from + PAGE_SIZE - 1))} de ${thousands(t)}`;
  });
  /** "3 tuyos · 183.238 de Open Food Facts", or what the search found. */
  readonly summary = computed(() => {
    const r = this.result();
    if (!r) return '';
    const mine = `${thousands(r.mine)} ${r.mine === 1 ? 'tuyo' : 'tuyos'}`;
    if (this.search().trim() || this.supermarket()) return `${thousands(r.total)} encontrados · ${mine}`;
    switch (this.source()) {
      case 'mine': return mine;
      case 'off': return `${thousands(r.total)} de Open Food Facts`;
      default: return `${mine} · ${thousands(r.total - r.mine)} de Open Food Facts`;
    }
  });
  readonly chainNames = computed(() => this.chains().map((c) => c.name));

  private readonly queries = new Subject<{ query: Query; debounce: boolean }>();
  private version = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    this.queries.pipe(
      // Typing waits a moment; filters and pages go at once.
      switchMap(({ query, debounce }) => (debounce ? of(query).pipe(debounceTime(250)) : of(query))),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      tap(() => { this.loading.set(true); this.error.set(false); }),
      switchMap((q) => this.foodService.inventory(q.q.trim(), q.source, q.supermarket, q.page, PAGE_SIZE).pipe(
        catchError(() => { this.error.set(true); return of(null); }))),
      takeUntilDestroyed(destroyRef),
    ).subscribe((r) => {
      this.loading.set(false);
      if (r) this.result.set(r);
    });
    this.loadChains();
    this.load();
  }

  /** Asks the page for the current filters (`debounce` while typing). */
  load(debounce = false): void {
    this.queries.next({
      query: { q: this.search(), source: this.source(), supermarket: this.supermarket(), page: this.page(), version: this.version },
      debounce,
    });
  }

  /** Reloads the page shown even if the filters didn't change (after saving or deleting). */
  reload(): void {
    this.version++;
    this.load();
  }

  onSearch(text: string): void {
    this.search.set(text);
    this.page.set(0);
    this.load(true);
  }

  setSource(s: InventorySource): void {
    this.source.set(s);
    this.page.set(0);
    this.load();
  }

  setSupermarket(value: string): void {
    this.supermarket.set(value || null);
    this.page.set(0);
    this.load();
  }

  goTo(page: number): void {
    if (page < 0 || page >= this.pages()) return;
    this.page.set(page);
    this.load();
    document.querySelector('.inv')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  clearFilters(): void {
    this.search.set('');
    this.source.set('all');
    this.supermarket.set(null);
    this.page.set(0);
    this.load();
  }

  /** "Hacendado · 500 g · 1 ud = 40 g". */
  meta(p: FoodProduct): string {
    const unit = p.unitGrams ? `1 ud ${p.custom ? '=' : '≈'} ${+p.unitGrams} g` : null;
    return [p.brand, p.quantity, unit].filter((x) => !!x).join(' · ');
  }

  openNew(): void {
    this.editing.set('new');
  }

  edit(p: FoodProduct): void {
    this.editing.set(this.editable(p, p.id ?? 0, p.name));
  }

  /** An Open Food Facts product with a wrong label: his corrected version will replace it. */
  correct(p: FoodProduct): void {
    if (p.custom || p.id == null) return;
    this.editing.set({ ...this.editable(p, 0, p.name.slice(0, 200)), replacesFoodId: p.id });
  }

  /** A catalog product (or one of his) as the start of a new food of his. */
  copy(p: FoodProduct): void {
    this.editing.set(this.editable(p, 0, p.custom ? `${p.name} (copia)`.slice(0, 200) : p.name.slice(0, 200)));
  }

  onSaved(): void {
    this.editing.set(null);
    this.loadChains(true);
    this.reload();
  }

  async delete(p: FoodProduct): Promise<void> {
    if (!p.custom || p.id == null) return;
    const restore = !!p.replacesFoodId;
    if (!await this.confirmer.ask(restore
      ? `¿Quitar tu corrección de «${p.name}» y volver al original de Open Food Facts? Las dietas donde ya lo usaste no cambian.`
      : `¿Eliminar «${p.name}»? Las dietas donde ya lo usaste no cambian.`)) return;
    this.busyId.set(p.id);
    this.foodService.remove(p.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notify.success(restore ? 'Original de Open Food Facts restaurado.' : 'Alimento eliminado.');
        if (this.items().length === 1 && this.page() > 0) this.page.update((x) => x - 1);
        this.loadChains(true);
        this.reload();
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, restore ? 'No se pudo restaurar el original.' : 'No se pudo eliminar el alimento.');
      },
    });
  }

  private editable(p: FoodProduct, id: number, name: string): EditableFood {
    return {
      id, name, brand: p.brand, supermarket: p.supermarket ? p.supermarket.slice(0, 200) : null,
      quantity: p.quantity ? p.quantity.slice(0, 100) : null, unitGrams: p.unitGrams ?? null,
      kcal: +p.kcal, protein: +p.protein, carbs: +p.carbs, fat: +p.fat,
    };
  }

  private loadChains(fresh = false): void {
    if (!fresh && this.chains().length) return;
    this.foodService.supermarkets().subscribe({
      next: (list) => this.chains.set(list),
      error: () => { /* the filter stays with what it had */ },
    });
  }
}
