import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { NotifyService } from '../../../core/services/notify.service';
import { RecipeService } from '../../../core/services/recipe.service';
import { SecureImg } from '../../../shared/components/secure-img';
import { RECIPE_CATEGORIES, RecipeSummary } from '../../../shared/models/recipe.model';
import { LibraryTabs } from '../library/library-tabs';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import { editedAgo, fullDate, matchesSearch, normalize, plural } from '../library/library';
import { recipeMeta } from '../../../shared/utils/recipe-format';
import { ConfirmService } from '../../../core/services/confirm.service';

/** What a card shows, computed once per list. */
interface Card {
  r: RecipeSummary;
  /** "420 kcal/ración · 15 min". */
  meta: string;
  macros: string;
  used: string;
  edited: string;
  editedTitle: string;
  actions: MenuAction[];
}

/** Library › Recetas: the recipe book the diets suggest for each meal (photo, kcal per serving, time). */
@Component({
  selector: 'app-recipe-list',
  imports: [RouterLink, MatIconModule, LibraryTabs, LibraryMenu, SecureImg],
  templateUrl: './recipe-list.html',
  styleUrl: './recipe-list.scss',
})
export class RecipeList {
  private readonly recipeService = inject(RecipeService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  readonly recipes = signal<RecipeSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly menuId = signal<number | null>(null);

  readonly search = signal('');
  readonly categories = RECIPE_CATEGORIES;
  /** null = every category. */
  readonly category = signal<string | null>(null);

  readonly summary = computed(() => {
    const used = this.recipes().filter((r) => r.dietCount > 0).length;
    return `${plural(this.recipes().length, 'receta', 'recetas')} · ${plural(used, 'usada', 'usadas')} en alguna dieta`;
  });

  readonly cards = computed((): Card[] => this.recipes().map((r) => this.card(r)));
  readonly shown = computed(() => {
    const q = this.search();
    const cat = this.category();
    return this.cards().filter((c) =>
      matchesSearch(q, c.r.name, c.r.category, c.r.description) && (cat === null || normalize(c.r.category) === normalize(cat)));
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.recipeService.findAll().subscribe({
      next: (r) => { this.recipes.set(r); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  private card(r: RecipeSummary): Card {
    const p = r.perServing;
    const edited = r.updatedAt ?? r.createdAt;
    return {
      r,
      meta: recipeMeta(r),
      macros: p.calories || p.protein || p.carbs || p.fat
        ? `P ${Math.round(p.protein)} · HC ${Math.round(p.carbs)} · G ${Math.round(p.fat)} por ración` : '',
      used: r.dietCount ? `En ${plural(r.dietCount, 'dieta', 'dietas')}` : 'Sin usar todavía',
      edited: editedAgo(edited),
      editedTitle: 'Última edición: ' + fullDate(edited),
      actions: [
        { key: 'edit', label: 'Editar', icon: 'edit' },
        { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true },
      ],
    };
  }

  onMenu(r: RecipeSummary, key: string): void {
    if (key === 'edit') this.router.navigate(['/trainer/recipes', r.id, 'edit']);
    if (key === 'delete') this.delete(r);
  }

  toggleCategory(c: string): void {
    this.category.update((cur) => (cur === c ? null : c));
  }

  async delete(r: RecipeSummary): Promise<void> {
    const where = r.dietCount
      ? ` Se quitará de ${r.dietCount === 1 ? 'la dieta que la sugiere' : `las ${r.dietCount} dietas que la sugieren`}.`
      : '';
    if (!await this.confirmer.ask(`¿Eliminar «${r.name}»?${where} No se puede deshacer.`)) return;
    this.busyId.set(r.id);
    this.recipeService.delete(r.id).subscribe({
      next: () => {
        this.recipes.update((list) => list.filter((x) => x.id !== r.id));
        this.busyId.set(null);
        this.notify.success('Receta eliminada.');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo eliminar la receta.');
      },
    });
  }

  clearFilters(): void {
    this.search.set('');
    this.category.set(null);
  }
}
