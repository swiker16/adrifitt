import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, shareReplay } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/** Product of the food catalog (Open Food Facts data, ODbL) with its label values per 100 g. */
export interface FoodProduct {
  /** null for the median of several products (macros filled automatically). */
  id: number | null;
  name: string;
  brand: string | null;
  /** Chains where it was seen ("Consum, Alcampo"); may be out of date. */
  supermarket: string | null;
  /** Package size ("500 g"). */
  quantity: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** The kcal don't match the macros on the label. */
  needsReview: boolean;
}

export interface Supermarket { name: string; products: number; }

export interface FoodMacrosItem {
  index: number;
  status: 'OK' | 'NOT_FOUND' | 'NO_QUANTITY' | 'UNIT';
  food: FoodProduct | null;
  unitGrams: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/** Public facts of the food catalog for the /datos-alimentos page. */
export interface FoodDatasetInfo {
  source: string;
  sourceUrl: string;
  license: string;
  licenseUrl: string;
  products: number;
  /** yyyy-MM-dd of the Open Food Facts export. */
  dataDate: string;
  /** Size of the zip offered for download. */
  sizeBytes: number;
  /** Chains where most products were seen, most first (may be out of date). */
  topSupermarkets: Supermarket[];
}

/** A few real rows of the downloadable file, written as in its CSV (decimal comma, "si" in «revisar»). */
export interface FoodDatasetSample {
  columns: string[];
  rows: string[][];
}

/** The ODbL download of the catalog. ngsw-bypass: the service worker must not cache a file of several MB. */
export const FOOD_DATASET_URL = `${API_BASE_URL}/public/foods/dataset?ngsw-bypass=1`;

/** Food catalog searched in our own backend (no query ever goes to Open Food Facts). */
@Injectable({ providedIn: 'root' })
export class FoodService {
  private readonly http = inject(HttpClient);
  private supermarkets$?: Observable<Supermarket[]>;

  /** Type-ahead search: products for what is written (2+ characters), optionally from one chain. */
  search(q: string, supermarket?: string | null, limit = 12): Observable<FoodProduct[]> {
    let params = new HttpParams().set('q', q).set('limit', limit);
    if (supermarket) params = params.set('supermarket', supermarket);
    return this.http.get<FoodProduct[]>(`${API_BASE_URL}/foods/search`, { params });
  }

  /** Supermarket chains of the catalog (asked once per session; the catalog only changes on deploys). */
  supermarkets(): Observable<Supermarket[]> {
    this.supermarkets$ ??= this.http.get<Supermarket[]>(`${API_BASE_URL}/foods/supermarkets`).pipe(shareReplay(1));
    return this.supermarkets$;
  }

  /** Macros from the food catalog for diet foods (name + quantity + unit). */
  macros(items: { foodName: string; quantity: number | null; unit: string | null }[]): Observable<{ items: FoodMacrosItem[]; calculated: number }> {
    return this.http.post<{ items: FoodMacrosItem[]; calculated: number }>(`${API_BASE_URL}/foods/macros`, { items });
  }

  datasetInfo(): Observable<FoodDatasetInfo> {
    return this.http.get<FoodDatasetInfo>(`${API_BASE_URL}/public/foods/dataset/info`);
  }

  /** Preview of the downloadable file (public). */
  datasetSample(limit = 4): Observable<FoodDatasetSample> {
    return this.http.get<FoodDatasetSample>(`${API_BASE_URL}/public/foods/sample`, { params: new HttpParams().set('limit', limit) });
  }
}
