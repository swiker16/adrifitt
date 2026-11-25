import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, shareReplay, tap } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/**
 * Product of the food catalog (Open Food Facts data, ODbL) or one of the trainer's own foods (`custom`),
 * with its label values per 100 g.
 */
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
  /** One of the trainer's own foods (Biblioteca › Alimentos). */
  custom?: boolean;
  /** Weight of one unit: the one the trainer wrote for his foods, the usual one for fruit, eggs… of the catalog. */
  unitGrams?: number | null;
  /** One of his foods that corrects this Open Food Facts product (its id in the catalog). */
  replacesFoodId?: number | null;
}

/** A food of the trainer's library (not in Open Food Facts), values per 100 g. */
export interface TrainerFood {
  id: number;
  name: string;
  brand: string | null;
  supermarket: string | null;
  /** Package size ("500 g"). */
  quantity: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Weight of one unit (a bar, a slice…), so "2 ud" can be calculated. */
  unitGrams: number | null;
  /** The Open Food Facts product this food corrects (it replaces it in the inventory and the search). */
  replacesFoodId: number | null;
  createdAt: string;
  updatedAt: string;
}

/** replacesFoodId only counts on create: correcting the same product again changes the correction he has. */
export type TrainerFoodRequest = Omit<TrainerFood, 'id' | 'createdAt' | 'updatedAt' | 'replacesFoodId'> & { replacesFoodId?: number | null };

/** Which foods the inventory lists: all, only the trainer's own, or only Open Food Facts. */
export type InventorySource = 'all' | 'mine' | 'off';

/** A page of the inventory (Biblioteca › Alimentos): the trainer's foods first, then the catalog's. */
export interface InventoryPage {
  items: FoodProduct[];
  /** Foods that match, from the chosen source. */
  total: number;
  /** The trainer's own foods that match (whatever the source). */
  mine: number;
  page: number;
  size: number;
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

/** Results already asked for, shared by every food combobox of the page (the diet editor has dozens). */
export const FOOD_SEARCH_CACHE = new Map<string, FoodProduct[]>();

export function clearFoodSearchCache(): void {
  FOOD_SEARCH_CACHE.clear();
}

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

  /**
   * Supermarket chains of the catalog and of the trainer's own foods (asked once per session, and again
   * after one of his foods changes).
   */
  supermarkets(): Observable<Supermarket[]> {
    this.supermarkets$ ??= this.http.get<Supermarket[]>(`${API_BASE_URL}/foods/supermarkets`).pipe(shareReplay(1));
    return this.supermarkets$;
  }

  /** Inventory page: the trainer's own foods and the Open Food Facts products. */
  inventory(q: string, source: InventorySource, supermarket: string | null, page: number, size = 24): Observable<InventoryPage> {
    let params = new HttpParams().set('q', q).set('source', source).set('page', page).set('size', size);
    if (supermarket) params = params.set('supermarket', supermarket);
    return this.http.get<InventoryPage>(`${API_BASE_URL}/trainer/foods/inventory`, { params });
  }

  /** The trainer's own foods (Biblioteca › Alimentos), by name. */
  mine(): Observable<TrainerFood[]> {
    return this.http.get<TrainerFood[]>(`${API_BASE_URL}/trainer/foods`);
  }

  create(food: TrainerFoodRequest): Observable<TrainerFood> {
    return this.http.post<TrainerFood>(`${API_BASE_URL}/trainer/foods`, food).pipe(tap(() => this.changed()));
  }

  update(id: number, food: TrainerFoodRequest): Observable<TrainerFood> {
    return this.http.put<TrainerFood>(`${API_BASE_URL}/trainer/foods/${id}`, food).pipe(tap(() => this.changed()));
  }

  remove(id: number): Observable<void> {
    return this.http.delete<void>(`${API_BASE_URL}/trainer/foods/${id}`).pipe(tap(() => this.changed()));
  }

  /** One of the trainer's foods changed: searches and chains already asked for are out of date. */
  private changed(): void {
    this.supermarkets$ = undefined;
    clearFoodSearchCache();
  }

  /** Macros from the food catalog for diet foods (name + quantity + unit). */
  macros(items: { foodName: string; quantity: number | null; unit: string | null; unitGrams?: number | null }[]): Observable<{ items: FoodMacrosItem[]; calculated: number }> {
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
