import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { DietService } from '../../../core/services/diet.service';
import { NotifyService } from '../../../core/services/notify.service';
import { DietSummary } from '../../../shared/models/diet.model';
import { LibraryTabs } from '../library/library-tabs';
import { LibraryMenu, MenuAction } from '../library/library-menu';
import { Assignees } from '../library/assignees';
import { PickerItem, TemplatePicker } from '../library/template-picker';
import {
  DIET_FILTERS, LibraryFilter, Visual, dietVisual, editedAgo, fullDate, matchesSearch, passesFilter, plural,
} from '../library/library';
import { ConfirmService } from '../../../core/services/confirm.service';

/** What a card shows, computed once per list. */
interface Card {
  d: DietSummary;
  visual: Visual;
  /** "7 días · ~2.150 kcal/día". */
  meta: string;
  edited: string;
  editedTitle: string;
  actions: MenuAction[];
}

type Status = 'active' | 'inactive' | null;

/** "1.950" (Spanish thousands separator also with four digits, like the diet names). */
const kcal = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Library › Dietas: the same cards, search and filters as the routines (mockup 07), plus active / inactive. */
@Component({
  selector: 'app-diet-list',
  imports: [RouterLink, MatIconModule, LibraryTabs, LibraryMenu, Assignees, TemplatePicker],
  templateUrl: './diet-list.html',
  styleUrl: './diet-list.scss',
})
export class DietList {
  private readonly dietService = inject(DietService);
  private readonly confirmer = inject(ConfirmService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  readonly diets = signal<DietSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal(false);
  /** Diet being duplicated, switched on/off or deleted (its card is dimmed). */
  readonly busyId = signal<number | null>(null);
  /** Card whose menu is open (drawn above the others). */
  readonly menuId = signal<number | null>(null);
  readonly pickerOpen = signal(false);

  readonly search = signal('');
  readonly filters = DIET_FILTERS;
  readonly filter = signal<LibraryFilter>(DIET_FILTERS[0]);
  readonly status = signal<Status>(null);

  /** Clients with a diet: each client follows one diet at most. */
  readonly assignedTotal = computed(() => this.diets().reduce((sum, d) => sum + (d.assignedCount ?? 0), 0));
  readonly summary = computed(() =>
    `${plural(this.diets().length, 'plantilla', 'plantillas')} · ${plural(this.assignedTotal(), 'cliente', 'clientes')} con dieta asignada`);

  readonly cards = computed((): Card[] => this.diets().map((d) => this.card(d)));
  readonly shown = computed(() => {
    const q = this.search();
    const f = this.filter();
    const st = this.status();
    return this.cards().filter((c) =>
      matchesSearch(q, c.d.name, c.d.objective) && passesFilter(f, c.d.name, c.d.objective)
      && (st === null || (st === 'active') === c.d.active));
  });

  readonly pickerItems = computed((): PickerItem[] =>
    this.cards().map((c) => ({ id: c.d.id, name: c.d.name, meta: c.meta + (c.d.active ? '' : ' · inactiva'), extra: c.d.objective })));

  constructor() {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.dietService.findAll().subscribe({
      next: (d) => { this.diets.set(d); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  private card(d: DietSummary): Card {
    const parts = [plural(d.dayCount ?? 0, 'día', 'días')];
    if (d.avgCalories) parts.push(`~${kcal(d.avgCalories)} kcal/día`);
    const edited = d.updatedAt ?? d.createdAt;
    const following = d.assignedCount ?? 0;
    return {
      d,
      visual: dietVisual(d.name, d.objective),
      meta: parts.join(' · '),
      edited: editedAgo(edited),
      editedTitle: 'Última edición: ' + fullDate(edited),
      actions: [
        { key: 'edit', label: 'Editar', icon: 'edit' },
        { key: 'duplicate', label: 'Duplicar', icon: 'content_copy' },
        d.active
          ? { key: 'assign', label: 'Asignar', icon: 'person_add' }
          : { key: 'assign', label: 'Asignar', icon: 'person_add', disabled: true, hint: 'Actívala para asignarla' },
        d.active
          ? { key: 'toggle', label: 'Desactivar', icon: 'toggle_off' }
          : { key: 'toggle', label: 'Activar', icon: 'toggle_on' },
        following > 0
          ? { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true, disabled: true,
              hint: `La ${following === 1 ? 'sigue 1 cliente' : `siguen ${following} clientes`}: asígnales otra antes` }
          : { key: 'delete', label: 'Eliminar', icon: 'delete', danger: true },
      ],
    };
  }

  onMenu(d: DietSummary, key: string): void {
    switch (key) {
      case 'edit': this.router.navigate(['/trainer/diets', d.id, 'edit']); break;
      case 'duplicate': this.duplicate(d.id); break;
      // The detail has the client picker with the start date and the note: it opens with the picker focused.
      case 'assign': this.router.navigate(['/trainer/diets', d.id], { queryParams: { asignar: 1 } }); break;
      case 'toggle': this.toggleStatus(d); break;
      case 'delete': this.delete(d); break;
    }
  }

  toggleStatusFilter(st: Exclude<Status, null>): void {
    this.status.update((cur) => (cur === st ? null : st));
  }

  /** Makes a copy and opens it in the editor (also "Duplicar plantilla"). */
  duplicate(id: number): void {
    if (this.busyId() !== null) return;
    this.busyId.set(id);
    this.dietService.duplicate(id).subscribe({
      next: (copy) => {
        this.busyId.set(null);
        this.pickerOpen.set(false);
        this.notify.success(`Copia creada: «${copy.name}». Cámbiale el nombre y lo que necesites.`);
        this.router.navigate(['/trainer/diets', copy.id, 'edit']);
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo duplicar la dieta.');
      },
    });
  }

  toggleStatus(d: DietSummary): void {
    if (this.busyId() !== null) return;
    this.busyId.set(d.id);
    this.dietService.toggleStatus(d.id).subscribe({
      next: (updated) => {
        this.busyId.set(null);
        this.diets.update((list) => list.map((x) => (x.id === d.id ? { ...x, active: updated.active } : x)));
        this.notify.success(updated.active ? 'Dieta activada.' : 'Dieta desactivada: ya no se puede asignar.');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo cambiar el estado de la dieta.');
      },
    });
  }

  async delete(d: DietSummary): Promise<void> {
    if ((d.assignedCount ?? 0) > 0) return;
    if (!await this.confirmer.ask(`¿Eliminar «${d.name}»? No se puede deshacer.`)) return;
    this.busyId.set(d.id);
    this.dietService.delete(d.id).subscribe({
      next: () => {
        this.diets.update((list) => list.filter((x) => x.id !== d.id));
        this.busyId.set(null);
        this.notify.success('Dieta eliminada.');
      },
      error: (err) => {
        this.busyId.set(null);
        this.notify.error(err, 'No se pudo eliminar. Puede estar asignada a un cliente.');
      },
    });
  }

  clearFilters(): void {
    this.search.set('');
    this.filter.set(DIET_FILTERS[0]);
    this.status.set(null);
  }
}
