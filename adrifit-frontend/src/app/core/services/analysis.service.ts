import { HttpClient, HttpEvent } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { AnalysisNoteRequest, ClientAnalysis, ReviewAnalysisRequest } from '../../shared/models/analysis.model';
import { API_BASE_URL } from '../config/api.config';

@Injectable({ providedIn: 'root' })
export class AnalysisService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  // ── Client ──────────────────────────────────────────────────────────────

  upload(title: string, analysisDate: string, clientComment: string | null, file: File): Observable<ClientAnalysis> {
    const fd = new FormData();
    fd.append('title', title);
    fd.append('analysisDate', analysisDate);
    if (clientComment) fd.append('clientComment', clientComment);
    fd.append('file', file);
    return this.http.post<ClientAnalysis>(`${this.base}/client/analyses`, fd);
  }

  /** Photos of the paper sheets, in this order: the server joins them into one PDF. */
  uploadPhotos(title: string, analysisDate: string, clientComment: string | null, photos: File[]): Observable<HttpEvent<ClientAnalysis>> {
    const fd = new FormData();
    fd.append('title', title);
    fd.append('analysisDate', analysisDate);
    if (clientComment) fd.append('clientComment', clientComment);
    photos.forEach((p, i) => fd.append('photos', p, `hoja-${i + 1}.${p.type === 'image/png' ? 'png' : 'jpg'}`));
    return this.http.post<ClientAnalysis>(`${this.base}/client/analyses`, fd, { reportProgress: true, observe: 'events' });
  }

  getMyAnalyses(): Observable<ClientAnalysis[]> {
    return this.http.get<ClientAnalysis[]>(`${this.base}/client/analyses`);
  }

  getMyAnalysis(id: number): Observable<ClientAnalysis> {
    return this.http.get<ClientAnalysis>(`${this.base}/client/analyses/${id}`);
  }

  deleteMyAnalysis(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/client/analyses/${id}`);
  }

  downloadContent(id: number, disposition: 'inline' | 'attachment', role: 'client' | 'trainer'): Observable<Blob> {
    const url = role === 'client'
      ? `${this.base}/client/analyses/${id}/content?disposition=${disposition}`
      : `${this.base}/analyses/${id}/content?disposition=${disposition}`;
    return this.http.get(url, { responseType: 'blob' });
  }

  // ── Trainer ─────────────────────────────────────────────────────────────

  findAll(status?: 'UPLOADED' | 'REVIEWED' | null): Observable<ClientAnalysis[]> {
    const q = status ? `?status=${status}` : '';
    return this.http.get<ClientAnalysis[]>(`${this.base}/analyses${q}`);
  }

  getForClient(clientId: number): Observable<ClientAnalysis[]> {
    return this.http.get<ClientAnalysis[]>(`${this.base}/clients/${clientId}/analyses`);
  }

  getById(id: number): Observable<ClientAnalysis> {
    return this.http.get<ClientAnalysis>(`${this.base}/analyses/${id}`);
  }

  review(id: number, request: ReviewAnalysisRequest): Observable<ClientAnalysis> {
    return this.http.patch<ClientAnalysis>(`${this.base}/analyses/${id}/review`, request);
  }

  /** Saves the internal note without marking the analysis as reviewed ('' removes it). */
  saveNote(id: number, trainerInternalNote: string): Observable<ClientAnalysis> {
    const body: AnalysisNoteRequest = { trainerInternalNote };
    return this.http.patch<ClientAnalysis>(`${this.base}/analyses/${id}/note`, body);
  }

  getPendingCount(): Observable<number> {
    return this.http.get<number>(`${this.base}/analyses/pending-count`);
  }
}
