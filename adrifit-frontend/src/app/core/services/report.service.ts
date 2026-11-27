import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpEvent } from '@angular/common/http';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { CheckInExtras, CoachFeedbackRequest, CreateWeeklyReportRequest, ReportForm, WeeklyReport } from '../../shared/models/report.model';

@Injectable({ providedIn: 'root' })
export class ReportService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = API_BASE_URL;

  /**
   * Client check-in: 5-7 photos, weight, an optional comment and, optionally, the pose of each photo
   * (same order as the files) and how the week went.
   */
  submitMine(
    weight: number,
    comments: string | null,
    photos: File[],
    measurements?: Record<string, number> | null,
    extras?: CheckInExtras,
    uploads: number[] = [],
  ): Observable<WeeklyReport> {
    const fd = new FormData();
    fd.append('weight', String(weight));
    // Photos already uploaded in the background go first: "poses" follows uploads, then files.
    uploads.forEach((id) => fd.append('uploads', String(id)));
    const offset = uploads.length;
    if (extras?.poses?.length) for (let i = 0; i < offset; i++) fd.append('poses', extras.poses[i] ?? 'OTHER');
    if (measurements && Object.keys(measurements).length) fd.append('measurements', JSON.stringify(measurements));
    if (comments && comments.trim()) fd.append('comments', comments.trim());
    photos.forEach((f, i) => {
      fd.append('files', f, f.name);
      // One pose per file, in the same position (the backend pairs them by order).
      if (extras?.poses?.length) fd.append('poses', extras.poses[offset + i] ?? 'OTHER');
    });
    for (const key of ['energyLevel', 'dietAdherence', 'trainingAdherence'] as const) {
      const value = extras?.[key];
      if (value != null) fd.append(key, String(value));
    }
    return this.http.post<WeeklyReport>(`${this.baseUrl}/reports`, fd);
  }

  /**
   * One check-in photo uploaded as soon as it is taken (with upload progress), so sending the check-in
   * later only carries its id. The server deletes it if the check-in is not sent within 24 hours.
   */
  uploadPhoto(file: File): Observable<HttpEvent<{ id: number; size: number }>> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    return this.http.post<{ id: number; size: number }>(`${this.baseUrl}/reports/uploads`, fd, { reportProgress: true, observe: 'events' });
  }

  /** A background-uploaded photo taken again or removed before sending. */
  deleteUpload(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/reports/uploads/${id}`);
  }

  /**
   * Client edits a check-in that has not been reviewed yet (weight / comment). The PUT replaces every
   * field, so the rest (energy, adherence, old waist / body fat) goes back unchanged.
   */
  updateMine(report: WeeklyReport, weight: number, comments: string | null): Observable<WeeklyReport> {
    const { waist, bodyFat, energyLevel, dietAdherence, trainingAdherence } = report;
    return this.http.put<WeeklyReport>(`${this.baseUrl}/reports/${report.id}`, {
      weight, comments, waist, bodyFat, energyLevel, dietAdherence, trainingAdherence,
    });
  }

  /** What the check-in asks for (body measurements depend on the plan and the client's sex). */
  form(): Observable<ReportForm> {
    return this.http.get<ReportForm>(`${this.baseUrl}/reports/form`);
  }

  findMine(): Observable<WeeklyReport[]> {
    return this.http.get<WeeklyReport[]>(`${this.baseUrl}/reports/mine`);
  }

  findAll(): Observable<WeeklyReport[]> {
    return this.http.get<WeeklyReport[]>(`${this.baseUrl}/reports`);
  }

  findPending(): Observable<WeeklyReport[]> {
    return this.http.get<WeeklyReport[]>(`${this.baseUrl}/reports/pending`);
  }

  findByClient(clientId: number): Observable<WeeklyReport[]> {
    return this.http.get<WeeklyReport[]>(`${this.baseUrl}/clients/${clientId}/reports`);
  }

  create(clientId: number, payload: CreateWeeklyReportRequest): Observable<WeeklyReport> {
    return this.http.post<WeeklyReport>(`${this.baseUrl}/clients/${clientId}/reports`, payload);
  }

  findById(id: number): Observable<WeeklyReport> {
    return this.http.get<WeeklyReport>(`${this.baseUrl}/reports/${id}`);
  }

  setFeedback(id: number, payload: CoachFeedbackRequest): Observable<WeeklyReport> {
    return this.http.patch<WeeklyReport>(`${this.baseUrl}/reports/${id}/feedback`, payload);
  }
}
