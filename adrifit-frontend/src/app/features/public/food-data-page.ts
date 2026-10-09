import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe, Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { FOOD_DATASET_URL, FoodDatasetInfo, FoodDatasetSample, FoodService } from '../../core/services/food.service';
import { PublicFrame } from './public-frame';

/** "Volver a …" for the page it was opened from (diet, settings, landing). */
export function backLabelFor(url: string | null | undefined): string {
  const path = (url ?? '').split(/[?#]/)[0];
  if (path === '/client/diet') return 'Volver a mi dieta';
  if (/^\/trainer\/diets\/(\d+|new)(\/|$)/.test(path)) return 'Volver a la dieta';
  if (path.startsWith('/trainer/diets')) return 'Volver a las dietas';
  if (/^\/(client|trainer)\/settings(\/|$)/.test(path)) return 'Volver a ajustes';
  if (path === '/' || path === '') return 'Volver al inicio';
  return 'Volver';
}

/** "2,9 MB" (what the file explorer shows); "unos 3 MB" until the real size is known. */
export function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return 'unos 3 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('es-ES')} KB`;
  return `${mb.toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

/**
 * /datos-alimentos (public): where the food catalog comes from (Open Food Facts), its licence (ODbL), the
 * download of our derived database (the ODbL asks to offer it under the same licence), a preview of the
 * file, how AdriFitt uses the data and the chains where most products were seen.
 */
@Component({
  selector: 'app-food-data-page',
  imports: [DecimalPipe, RouterLink, MatIconModule, PublicFrame],
  templateUrl: './food-data-page.html',
  styleUrl: './food-data-page.scss',
})
export class FoodDataPage {
  private readonly foods = inject(FoodService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly downloadUrl = FOOD_DATASET_URL;
  readonly fileName = 'alimentos-open-food-facts-es.zip';
  readonly odblUrl = 'https://opendatacommons.org/licenses/odbl/1-0/';
  readonly dbclUrl = 'https://opendatacommons.org/licenses/dbcl/1-0/';

  readonly info = signal<FoodDatasetInfo | null>(null);
  readonly infoState = signal<'loading' | 'ok' | 'error'>('loading');
  /** Real rows of the file; null (no preview) while loading or if the call fails. */
  readonly sample = signal<FoodDatasetSample | null>(null);

  private readonly previous = (this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;
  /** Opened from inside the app (diet, settings...): "Volver" takes back there. */
  readonly canGoBack = !!this.previous;
  readonly backLabel = backLabelFor(this.previous?.finalUrl ? this.router.serializeUrl(this.previous.finalUrl) : null);
  /** Opened from a link or a new tab: a signed-in user goes to their own area. */
  readonly homeLink = computed(() => {
    if (!this.auth.isAuthenticated()) return '/';
    return this.auth.role() === 'TRAINER' ? '/trainer' : this.auth.role() === 'CLIENT' ? '/client' : '/';
  });

  readonly size = computed(() => formatSize(this.info()?.sizeBytes));
  /** dd/MM/yyyy of the Open Food Facts export. */
  readonly dataDate = computed(() => {
    const [y, m, d] = (this.info()?.dataDate ?? '2026-10-07').split('-');
    return `${d}/${m}/${y}`;
  });
  /** Bars relative to the chain with most products. */
  readonly chains = computed(() => {
    const top = this.info()?.topSupermarkets ?? [];
    const max = Math.max(1, ...top.map((c) => c.products));
    return top.map((c) => ({ ...c, pct: Math.max(2, Math.round((c.products / max) * 100)) }));
  });

  constructor() {
    this.foods.datasetInfo().subscribe({
      next: (i) => {
        this.info.set(i);
        this.infoState.set('ok');
      },
      // The page still explains everything; only the count and the chains are missing.
      error: () => this.infoState.set('error'),
    });
    this.foods.datasetSample(4).subscribe({
      next: (s) => this.sample.set(s.rows.length ? s : null),
      error: () => this.sample.set(null),
    });
  }

  /** Values per 100 g: right-aligned like numbers. */
  isNumeric(column: string): boolean {
    return column.endsWith('_100g');
  }

  back(): void {
    this.location.back();
  }
}
