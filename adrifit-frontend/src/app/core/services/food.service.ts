import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Food, FoodProvider, FoodRequest, MacroCalcItem, MacroCalcResponse } from '../../shared/models/food.model';
import { API_BASE_URL } from '../config/api.config';

/** Food catalog with macros per 100 g (reference table, trainer's foods, USDA FoodData Central and Open Food Facts). */
@Injectable({ providedIn: 'root' })
export class FoodService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/foods`;

  search(q = '', limit = 20): Observable<Food[]> {
    const params = new HttpParams().set('q', q).set('limit', limit);
    return this.http.get<Food[]>(this.base, { params });
  }

  /** Search in USDA FoodData Central or Open Food Facts (already imported results come with their id). */
  searchExternal(q: string, provider: FoodProvider, limit = 15): Observable<Food[]> {
    const params = new HttpParams().set('q', q).set('provider', provider).set('limit', limit);
    return this.http.get<Food[]>(`${this.base}/external`, { params });
  }

  /** Adds an external food to the catalog: USDA fdcId or Open Food Facts barcode. */
  importExternal(provider: FoodProvider, externalId: string): Observable<Food> {
    return this.http.post<Food>(`${this.base}/import`, { provider, externalId });
  }

  calculate(items: MacroCalcItem[]): Observable<MacroCalcResponse> {
    return this.http.post<MacroCalcResponse>(`${this.base}/calculate`, { items });
  }

  create(request: FoodRequest): Observable<Food> {
    return this.http.post<Food>(this.base, request);
  }

  update(id: number, request: FoodRequest): Observable<Food> {
    return this.http.put<Food>(`${this.base}/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
}
