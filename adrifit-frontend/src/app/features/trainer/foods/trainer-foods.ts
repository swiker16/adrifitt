import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { FoodService, TrainerFood } from '../../../core/services/food.service';
import { NotifyService } from '../../../core/services/notify.service';
import { LibraryTabs } from '../library/library-tabs';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import { editedAgo, fullDate, matchesSearch, normalize, plural } from '../library/library';
import { FoodDialog } from './food-dialog';

/** What a card shows, computed once per list. */
interface Card {
  f: TrainerFood;
  /** "Gadis · 450 g". */
  meta: string;
  /** Each chain of the food ("Gadis, Froiz" → two tags). */
  chains: string[];
  edited: string;
  editedTitle: string;
}

/** A supermarket chain of the trainer's foods (filter chip). */
interface Chain { key: string; name: string; }

const splitChains = (s: string | null): string[] => (s ?? '').split(',').map((x) => x.trim()).filter((x) => !!x);

/**
 * Library › Alimentos: the trainer's own foods, for products that are not in Open Food Facts. The diet
 * editor's search shows them first, marked «Tuyo». Diets copy the values when a food is picked, so
 * editing or deleting one here never changes a diet already written.
 */
@Component({
  selector: 'app-trainer-foods',
  imports: [MatIconModule, DecimalPipe, LibraryTabs, LibraryMenu, FoodDialog],
  templateUrl: './trainer-foods.html',
  styleUrl: './trainer-foods.scss',
})
export class TrainerFoods {
  private readonly foodService = inject(FoodService);
  private readonly notify = inject(NotifyService);

  readonly foods = signal<TrainerFood[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  /** Food being deleted (its card is dimmed). */
  readonly busyId = signal<number | null>(null);
  /** Card whose menu is open (drawn above the others). */
  readonly menuId = signal<number | null>(null);
  /** The dialog: 'new', the food being edited, or closed. */
  readonly editing = signal<TrainerFood | 'new' | null>(null);

  readonly search = signal('');
  /** Chain chosen in the chips (its normalized key), null = every one. */
  readonly chain = signal<string | null>(null);

  readonly actions: MenuAction[] = [
    { key: 'edit', label: 'Editar', icon: 'edit' },
    { key: 'duplicate', label: 'Duplicar', icon: 'content_copy' },
    { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true },
  ];

  readonly summary = computed(() => {
    const n = this.foods().length;
    return `${plural(n, 'alimento propio', 'alimentos propios')} · salen los primeros al buscar en el editor de dietas`;
  });

  /** Chains of the trainer's foods, alphabetically (each written as the first food that has it). */
  readonly chains = computed((): Chain[] => {
    const byKey = new Map<string, string>();
    for (const f of this.foods()) for (const s of splitChains(f.supermarket)) if (!byKey.has(normalize(s))) byKey.set(normalize(s), s);
    return [...byKey].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  /** Chains for the form's suggestions: the catalog's plus the trainer's own. */
  readonly allChains = signal<string[]>([]);

  readonly cards = computed((): Card[] => this.foods().map((f) => ({
    f,
    meta: [f.brand, f.quantity].filter((x) => !!x).join(' · ') || 'Sin marca',
    chains: splitChains(f.supermarket),
    edited: editedAgo(f.updatedAt ?? f.createdAt).replace(/^Editada/, 'Editado'),
    editedTitle: 'Última edición: ' + fullDate(f.updatedAt ?? f.createdAt),
  })));

  readonly shown = computed(() => {
    const q = this.search();
    const ch = this.chain();
    return this.cards().filter((c) => matchesSearch(q, c.f.name, c.f.brand, c.f.supermarket)
      && (ch === null || c.chains.some((s) => normalize(s) === ch)));
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.foodService.mine().subscribe({
      next: (f) => { this.foods.set(f); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  openNew(): void {
    this.loadChains();
    this.editing.set('new');
  }

  openEdit(f: TrainerFood): void {
    this.loadChains();
    this.editing.set(f);
  }

  onMenu(f: TrainerFood, key: string): void {
    switch (key) {
      case 'edit': this.openEdit(f); break;
      case 'duplicate': this.loadChains(); this.editing.set({ ...f, id: 0, name: `${f.name} (copia)`.slice(0, 200) }); break;
      case 'delete': this.delete(f); break;
    }
  }

  /** Saved in the dialog: put it in its place of the list (by name). */
  onSaved(saved: TrainerFood): void {
    this.editing.set(null);
    this.foods.update((list) => [...list.filter((x) => x.id !== saved.id), saved]
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) || a.id - b.id));
  }

  delete(f: TrainerFood): void {
    if (!confirm(`¿Eliminar «${f.name}»? Las dietas donde ya lo usaste no cambian.`)) return;
    this.busyId.set(f.id);
    this.foodService.remove(f.id).subscribe({
      next: () => {
        this.foods.update((list) => list.filter((x) => x.id !== f.id));
        this.busyId.set(null);
        this.notify.success('Alimento eliminado.');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo eliminar el alimento.');
      },
    });
  }

  clearFilters(): void {
    this.search.set('');
    this.chain.set(null);
  }

  private loadChains(): void {
    if (this.allChains().length) return;
    this.foodService.supermarkets().subscribe({
      next: (list) => this.allChains.set(list.map((s) => s.name)),
      error: () => { /* only suggestions: the field stays free text */ },
    });
  }
}
