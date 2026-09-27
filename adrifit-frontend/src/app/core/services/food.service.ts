import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/** Food from USDA FoodData Central, values per 100 g (names in English). */
export interface UsdaFood {
  fdcId: string;
  name: string;
  category?: string | null;
  kcal: number;
  protein: number;
  /** Available carbohydrates (without fibre), like EU labels. */
  carbs: number;
  fat: number;
  fiber?: number | null;
}

export interface UsdaMacrosItem {
  index: number;
  status: 'OK' | 'NOT_FOUND' | 'NO_QUANTITY' | 'UNIT';
  food: UsdaFood | null;
  unitGrams: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

/** Food data from USDA FoodData Central through the backend (which keeps the API key). */
@Injectable({ providedIn: 'root' })
export class FoodService {
  private readonly http = inject(HttpClient);

  search(q: string, limit = 8): Observable<UsdaFood[]> {
    const params = new HttpParams().set('q', q).set('limit', limit);
    return this.http.get<UsdaFood[]>(`${API_BASE_URL}/foods/search`, { params });
  }

  /** Macros from USDA for diet foods written in Spanish (name + quantity + unit). */
  macros(items: { foodName: string; quantity: number | null; unit: string | null }[]): Observable<{ items: UsdaMacrosItem[]; calculated: number }> {
    return this.http.post<{ items: UsdaMacrosItem[]; calculated: number }>(`${API_BASE_URL}/foods/macros`, { items });
  }
}
