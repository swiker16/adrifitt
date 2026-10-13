import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { Recipe, RecipeRequest, RecipeSaveResult, RecipeSummary } from '../../shared/models/recipe.model';
import { API_BASE_URL } from '../config/api.config';

/** The trainer's recipe book (the client gets its recipes inside its diet). */
@Injectable({ providedIn: 'root' })
export class RecipeService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/trainer/recipes`;

  findAll(): Observable<RecipeSummary[]> {
    return this.http.get<RecipeSummary[]>(this.base);
  }

  findById(id: number): Observable<Recipe> {
    return this.http.get<Recipe>(`${this.base}/${id}`);
  }

  create(request: RecipeRequest): Observable<RecipeSaveResult> {
    return this.http.post<RecipeSaveResult>(this.base, request);
  }

  update(id: number, request: RecipeRequest): Observable<RecipeSaveResult> {
    return this.http.put<RecipeSaveResult>(`${this.base}/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  uploadPhoto(id: number, file: File): Observable<Recipe> {
    const body = new FormData();
    body.append('file', file);
    return this.http.post<Recipe>(`${this.base}/${id}/photo`, body);
  }

  deletePhoto(id: number): Observable<Recipe> {
    return this.http.delete<Recipe>(`${this.base}/${id}/photo`);
  }
}
