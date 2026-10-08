import { apiErrorMessage } from '../../../shared/utils/download';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { DietService } from '../../../core/services/diet.service';
import { Diet, DietDay, DietMacrosResult } from '../../../shared/models/diet.model';

@Component({
  selector: 'app-diet-details',
  imports: [RouterLink, DecimalPipe, MatIconModule],
  templateUrl: './diet-details.html',
  styleUrl: './diet-details.scss',
})
export class DietDetails {
  private readonly dietService = inject(DietService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly diet = signal<Diet | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly activeDayIndex = signal(0);
  readonly filling = signal(false);
  readonly fillResult = signal<DietMacrosResult | null>(null);
  readonly fillError = signal('');

  constructor() {
    const id = +(this.route.snapshot.paramMap.get('id') ?? 0);
    this.dietService.findById(id).subscribe({
      next: (d) => { this.diet.set(d); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
  }

  /**
   * Foods and alternatives still without kcal/macros that filling can fix: a row without a quantity
   * ("o pan integral") never gets macros, so it doesn't count.
   */
  missingMacros(): number {
    return (this.diet()?.days ?? []).flatMap((d) => d.meals ?? []).flatMap((m) => m.foods ?? [])
      .flatMap((f) => [f, ...(f.alternatives ?? [])])
      .filter((x) => !this.hasMacros(x) && x.quantity != null && +x.quantity > 0).length;
  }

  hasMacros(x: { calories?: number; proteinGrams?: number; carbsGrams?: number; fatGrams?: number }): boolean {
    return [x.calories, x.proteinGrams, x.carbsGrams, x.fatGrams].some((v) => v !== null && v !== undefined);
  }

  /** "Hacendado · Mercadona" of a food or alternative picked from the food catalog. */
  origin(x: { brand?: string; supermarket?: string }): string {
    return [x.brand, x.supermarket].filter((v) => !!v).join(' · ');
  }

  /** Fills kcal and macros from the food catalog; `overwrite` recalculates the ones already set too. */
  fillMacros(overwrite = false): void {
    const id = this.diet()?.id;
    if (!id) return;
    if (overwrite && !confirm('Se volverán a calcular con la base de alimentos las kcal y macros de los alimentos y alternativas, también los que escribiste a mano (los elegidos de un supermercado se mantienen). ¿Continuar?')) return;
    this.filling.set(true);
    this.fillError.set('');
    this.dietService.fillMacros(id, overwrite).subscribe({
      next: (r) => { this.diet.set(r.diet); this.fillResult.set(r); this.filling.set(false); },
      error: (err) => { this.fillError.set(apiErrorMessage(err, 'No se han podido calcular los macros.')); this.filling.set(false); },
    });
  }

  /** Diet totals add up every day type; shown as the average per day. */
  perDay(total: number | null | undefined): number {
    const days = this.diet()?.days?.length || 1;
    return (total ?? 0) / days;
  }

  activeDay(): DietDay | null {
    const diet = this.diet();
    if (!diet?.days?.length) return null;
    return diet.days[this.activeDayIndex()] ?? null;
  }

  duplicate(): void {
    const id = this.diet()?.id;
    if (!id) return;
    this.dietService.duplicate(id).subscribe({
      next: (d) => this.router.navigate(['/trainer/diets', d.id]),
    });
  }

  toggleStatus(): void {
    const id = this.diet()?.id;
    if (!id) return;
    this.dietService.toggleStatus(id).subscribe({
      next: (d) => this.diet.update(old => old ? { ...old, active: d.active } : null),
    });
  }

  delete(): void {
    const id = this.diet()?.id;
    if (!id || !confirm('¿Eliminar esta dieta? Solo se puede si no está asignada activamente.')) return;
    this.dietService.delete(id).subscribe({
      next: () => this.router.navigate(['/trainer/diets']),
      error: (err) => alert(apiErrorMessage(err, 'No se pudo eliminar.')),
    });
  }
}
