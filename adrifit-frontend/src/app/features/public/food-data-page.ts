import { Component, inject, signal } from '@angular/core';
import { DecimalPipe, Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { FOOD_DATASET_URL, FoodDatasetInfo, FoodService } from '../../core/services/food.service';
import { PublicFrame } from './public-frame';

/**
 * /datos-alimentos (public): where the food catalog comes from (Open Food Facts), its licence (ODbL)
 * and the download of our derived database, which the ODbL asks to offer under the same licence.
 */
@Component({
  selector: 'app-food-data-page',
  imports: [DecimalPipe, RouterLink, MatIconModule, PublicFrame],
  template: `
    <app-public-frame>
      <div class="page-head">
        <h1>Datos de <span class="accent">alimentos</span></h1>
        <p>De dónde salen los alimentos y los valores nutricionales que ves en AdriFitt, y cómo descargarlos.</p>
      </div>

      <section class="card" aria-labelledby="fd-source">
        <h2 id="fd-source" class="card-title"><mat-icon>storage</mat-icon> La base de datos</h2>
        <dl class="facts">
          <div><dt>Fuente</dt><dd><a [href]="info()?.sourceUrl ?? 'https://es.openfoodfacts.org'" target="_blank" rel="noopener">Open Food Facts</a></dd></div>
          <div><dt>Licencia</dt><dd>
            <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>
            (contenidos: <a href="https://opendatacommons.org/licenses/dbcl/1-0/" target="_blank" rel="noopener">DbCL 1.0</a>)
          </dd></div>
          <div><dt>Fecha de los datos</dt><dd>{{ dataDate() }}</dd></div>
          @if (info(); as i) {
            <div><dt>Productos</dt><dd>{{ i.products | number }}</dd></div>
          }
        </dl>
        <a class="btn btn-primary btn-lg btn-block download" [href]="downloadUrl" download="alimentos-open-food-facts-es.zip">
          <mat-icon>download</mat-icon> Descargar la base de datos
        </a>
        <p class="hint">Fichero .zip (unos 3 MB) con el CSV (UTF-8, separador «;», coma decimal y valores por 100 g)
          y un LEEME.txt con la licencia. Gratis y bajo la misma licencia ODbL.</p>
      </section>

      <section class="card legal" aria-labelledby="fd-legal">
        <h2 id="fd-legal" class="card-title"><mat-icon>gavel</mat-icon> Nota legal</h2>
        <p>La información de productos (nombre, marca, supermercado, cantidad y valores por 100 g de energía, proteínas,
          hidratos de carbono y grasas) procede de <a href="https://openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>,
          una base de datos colaborativa publicada por la asociación sin ánimo de lucro Open Food Facts.</p>
        <p>La base de datos está disponible bajo la
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License (ODbL) 1.0</a>
          y sus contenidos individuales bajo la
          <a href="https://opendatacommons.org/licenses/dbcl/1-0/" target="_blank" rel="noopener">Database Contents License (DbCL) 1.0</a>.
          AdriFitt usa un extracto adaptado (productos vendidos en España, sin códigos de barras, con duplicados eliminados y
          normalizado). Conforme a la ODbL, ofrecemos gratis esta base de datos derivada, bajo la misma licencia, para descargar
          en esta página. Las condiciones de uso de AdriFitt no limitan los derechos que la ODbL concede sobre estos datos.</p>
        <p>Open Food Facts no avala ni patrocina AdriFitt. Las marcas y los nombres de supermercados se citan solo para
          identificar los productos y pertenecen a sus titulares; el supermercado indica dónde se ha visto el producto y puede no
          estar actualizado.</p>
        <p>Los datos los aportan voluntarios y pueden contener errores u omisiones: los valores son orientativos y no sustituyen
          la información del etiquetado (consulta siempre la etiqueta, sobre todo los alérgenos) ni el consejo de un profesional
          sanitario.</p>
        <p>La búsqueda de alimentos se hace en nuestros propios servidores: no enviamos ninguna consulta ni dato personal a
          Open Food Facts.</p>
      </section>

      @if (canGoBack) {
        <button type="button" class="back-link" (click)="back()"><mat-icon>arrow_back</mat-icon> Volver</button>
      } @else {
        <a routerLink="/" class="back-link"><mat-icon>arrow_back</mat-icon> Ir a AdriFitt</a>
      }
    </app-public-frame>
  `,
  styleUrl: './food-data-page.scss',
})
export class FoodDataPage {
  private readonly foods = inject(FoodService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  readonly downloadUrl = FOOD_DATASET_URL;
  readonly info = signal<FoodDatasetInfo | null>(null);
  /** Opened from inside the app (diet, settings...): "Volver" takes back there. */
  readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  constructor() {
    this.foods.datasetInfo().subscribe({
      next: (i) => this.info.set(i),
      // The page still explains everything; only the count is missing.
      error: () => this.info.set(null),
    });
  }

  /** dd/MM/yyyy of the Open Food Facts export. */
  dataDate(): string {
    const [y, m, d] = (this.info()?.dataDate ?? '2026-10-07').split('-');
    return `${d}/${m}/${y}`;
  }

  back(): void {
    this.location.back();
  }
}
