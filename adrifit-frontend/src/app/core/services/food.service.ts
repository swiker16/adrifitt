import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/** Product from Open Food Facts with its label values per 100 g. */
export interface OffFood {
  /** Barcode. */
  code: string | null;
  name: string;
  brand?: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
}

export interface FoodMacrosItem {
  index: number;
  status: 'OK' | 'NOT_FOUND' | 'NO_QUANTITY' | 'UNIT';
  food: OffFood | null;
  unitGrams: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/** Food data from Open Food Facts through the backend (nothing is stored). */
@Injectable({ providedIn: 'root' })
export class FoodService {
  private readonly http = inject(HttpClient);

  /** Explicit search (Open Food Facts asks not to search while typing: it is rate limited). */
  search(q: string, limit = 8): Observable<OffFood[]> {
    const params = new HttpParams().set('q', q).set('limit', limit);
    return this.http.get<OffFood[]>(`${API_BASE_URL}/foods/search`, { params });
  }

  /** Macros from Open Food Facts for diet foods (name + quantity + unit). */
  macros(items: { foodName: string; quantity: number | null; unit: string | null }[]): Observable<{ items: FoodMacrosItem[]; calculated: number }> {
    return this.http.post<{ items: FoodMacrosItem[]; calculated: number }>(`${API_BASE_URL}/foods/macros`, { items });
  }
}
