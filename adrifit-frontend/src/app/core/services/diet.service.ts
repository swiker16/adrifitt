import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ActiveDietAssignment, AssignDietRequest, ClientDiet, CreateDietRequest, Diet, DietClient, DietMacrosResult, DietSummary,
} from '../../shared/models/diet.model';
import { API_BASE_URL } from '../config/api.config';

@Injectable({ providedIn: 'root' })
export class DietService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  // ── Trainer ────────────────────────────────────────────────────────────

  findAll(): Observable<DietSummary[]> {
    return this.http.get<DietSummary[]>(`${this.base}/trainer/diets`);
  }

  findById(id: number): Observable<Diet> {
    return this.http.get<Diet>(`${this.base}/trainer/diets/${id}`);
  }

  create(request: CreateDietRequest): Observable<Diet> {
    return this.http.post<Diet>(`${this.base}/trainer/diets`, request);
  }

  update(id: number, request: CreateDietRequest): Observable<Diet> {
    return this.http.put<Diet>(`${this.base}/trainer/diets/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/trainer/diets/${id}`);
  }

  duplicate(id: number): Observable<Diet> {
    return this.http.post<Diet>(`${this.base}/trainer/diets/${id}/duplicate`, {});
  }

  /** Fills kcal and macros of foods and alternatives from the food catalog (keeps the ones already set unless overwrite). */
  fillMacros(id: number, overwrite = false): Observable<DietMacrosResult> {
    return this.http.post<DietMacrosResult>(`${this.base}/trainer/diets/${id}/macros?overwrite=${overwrite}`, {});
  }

  toggleStatus(id: number): Observable<Diet> {
    return this.http.patch<Diet>(`${this.base}/trainer/diets/${id}/status`, {});
  }

  /** Clients who follow this diet right now, newest assignment first. */
  activeClients(id: number): Observable<DietClient[]> {
    return this.http.get<DietClient[]>(`${this.base}/trainer/diets/${id}/clients`);
  }

  /** The active diet (id and name) of every client that has one. */
  activeAssignments(): Observable<ActiveDietAssignment[]> {
    return this.http.get<ActiveDietAssignment[]>(`${this.base}/trainer/diets/active-assignments`);
  }

  /** PDF of the diet itself, without client data. */
  downloadPdf(id: number): Observable<Blob> {
    return this.http.get(`${this.base}/trainer/diets/${id}/pdf`, { responseType: 'blob' });
  }

  assignToClient(clientId: number, request: AssignDietRequest): Observable<ClientDiet> {
    return this.http.post<ClientDiet>(`${this.base}/clients/${clientId}/diets/assign`, request);
  }

  getActiveForClient(clientId: number): Observable<ClientDiet> {
    return this.http.get<ClientDiet>(`${this.base}/clients/${clientId}/diets/active`);
  }

  getHistoryForClient(clientId: number): Observable<ClientDiet[]> {
    return this.http.get<ClientDiet[]>(`${this.base}/clients/${clientId}/diets`);
  }

  downloadClientPdf(clientId: number): Observable<Blob> {
    return this.http.get(`${this.base}/clients/${clientId}/diets/active/pdf`, { responseType: 'blob' });
  }

  // ── Client ─────────────────────────────────────────────────────────────

  getMyDiet(): Observable<ClientDiet> {
    return this.http.get<ClientDiet>(`${this.base}/client/diet`);
  }

  downloadMyDietPdf(): Observable<Blob> {
    return this.http.get(`${this.base}/client/diet/pdf`, { responseType: 'blob' });
  }
}
