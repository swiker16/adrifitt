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

  /** Foods of the diet still without kcal/macros. */
  missingMacros(): number {
    return (this.diet()?.days ?? []).flatMap((d) => d.meals ?? []).flatMap((m) => m.foods ?? [])
      .filter((f) => !f.calories && !f.proteinGrams && !f.carbsGrams && !f.fatGrams).length;
  }

  /** Fills kcal and macros from Open Food Facts; `overwrite` recalculates the ones already set too. */
  fillMacros(overwrite = false): void {
    const id = this.diet()?.id;
    if (!id) return;
    if (overwrite && !confirm('Se volverán a calcular con Open Food Facts las kcal y macros de todos los alimentos, también los que escribiste a mano. ¿Continuar?')) return;
    this.filling.set(true);
    this.fillError.set('');
    this.dietService.fillMacros(id, overwrite).subscribe({
      next: (r) => { this.diet.set(r.diet); this.fillResult.set(r); this.filling.set(false); },
      error: (err) => { this.fillError.set(apiErrorMessage(err, 'No se ha podido consultar Open Food Facts.')); this.filling.set(false); },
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
