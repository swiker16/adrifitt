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
  readonly calculating = signal(false);
  readonly macrosResult = signal<DietMacrosResult | null>(null);
  readonly macrosError = signal('');

  constructor() {
    const id = +(this.route.snapshot.paramMap.get('id') ?? 0);
    this.dietService.findById(id).subscribe({
      next: (d) => { this.diet.set(d); this.loading.set(false); },
      error: () => { this.error.set(true); this.loading.set(false); },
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

  /** Fills kcal and macros from the food catalog; `overwrite` recalculates the ones already set too. */
  calculateMacros(overwrite = false): void {
    const id = this.diet()?.id;
    if (!id) return;
    if (overwrite && !confirm('Se recalcularán las kcal y macros de todos los alimentos que estén en la base de alimentos, también los que escribiste a mano. ¿Continuar?')) return;
    this.calculating.set(true);
    this.macrosError.set('');
    this.dietService.calculateMacros(id, overwrite).subscribe({
      next: (r) => { this.diet.set(r.diet); this.macrosResult.set(r); this.calculating.set(false); },
      error: (err) => {
        this.macrosError.set(err?.error?.message ?? 'No se han podido calcular los macros.');
        this.calculating.set(false);
      },
    });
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
      error: (err) => alert(err?.error?.message ?? 'No se pudo eliminar.'),
    });
  }
}
