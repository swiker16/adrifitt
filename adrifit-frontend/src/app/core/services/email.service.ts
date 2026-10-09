import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { EmailMessage, EmailPreview, SendEmailRequest } from '../../shared/models/email.model';
import { API_BASE_URL } from '../config/api.config';

@Injectable({ providedIn: 'root' })
export class EmailService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/emails`;

  findAll(clientId?: number | null): Observable<EmailMessage[]> {
    const params = clientId ? new HttpParams().set('clientId', clientId) : undefined;
    return this.http.get<EmailMessage[]>(this.base, { params });
  }

  findById(id: number): Observable<EmailMessage> {
    return this.http.get<EmailMessage>(`${this.base}/${id}`);
  }

  send(request: SendEmailRequest): Observable<EmailMessage[]> {
    return this.http.post<EmailMessage[]>(this.base, request);
  }

  /** The custom e-mail as this client would get it (nothing is stored or sent). */
  preview(clientId: number, subject: string, body: string): Observable<EmailPreview> {
    return this.http.post<EmailPreview>(`${this.base}/preview`, { clientId, subject, body });
  }

  /** Sends a failed e-mail again. */
  retry(id: number): Observable<EmailMessage> {
    return this.http.post<EmailMessage>(`${this.base}/${id}/retry`, {});
  }

  /** "test" (kept in the outbox, not sent) or "smtp". */
  mode(): Observable<{ mode: string }> {
    return this.http.get<{ mode: string }>(`${this.base}/mode`);
  }
}
