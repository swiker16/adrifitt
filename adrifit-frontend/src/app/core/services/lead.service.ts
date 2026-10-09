import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { AuthResponse } from '../../shared/models/auth.model';
import { PhotoPose } from '../../shared/models/photo.model';
import {
  ActivationInfo,
  ApproveLeadRequest,
  ClientQuestionnaireStatus,
  ContactRequest,
  LeadCounts,
  LeadDetail,
  LeadStatus,
  LeadSummary,
  Questionnaire,
  QuestionnaireInfo,
  QuestionnaireTemplateAdmin,
  QuestionnaireTemplateId,
  QuestionnaireTemplateRequest,
  QuestionnaireView,
} from '../../shared/models/lead.model';
import { API_BASE_URL } from '../config/api.config';

/** New client intake: public contact/questionnaire/activation + the trainer's "Solicitudes". */
@Injectable({ providedIn: 'root' })
export class LeadService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  // ── Questionnaires (trainer) ────────────────────────────────────────────

  questionnaires(): Observable<QuestionnaireTemplateAdmin[]> {
    return this.http.get<QuestionnaireTemplateAdmin[]>(`${this.base}/questionnaires`);
  }

  updateQuestionnaire(id: QuestionnaireTemplateId, request: QuestionnaireTemplateRequest): Observable<QuestionnaireTemplateAdmin> {
    return this.http.put<QuestionnaireTemplateAdmin>(`${this.base}/questionnaires/${id}`, request);
  }

  /** A new questionnaire, copied from another one (the basic one by default). */
  createQuestionnaire(title: string, copyOf: QuestionnaireTemplateId | null): Observable<QuestionnaireTemplateAdmin> {
    return this.http.post<QuestionnaireTemplateAdmin>(`${this.base}/questionnaires`, { title, copyOf });
  }

  /** Deletes one the trainer created. */
  deleteQuestionnaire(id: QuestionnaireTemplateId): Observable<void> {
    return this.http.delete<void>(`${this.base}/questionnaires/${id}`);
  }

  /** Back to the original questionnaire. */
  resetQuestionnaire(id: QuestionnaireTemplateId): Observable<QuestionnaireTemplateAdmin> {
    return this.http.delete<QuestionnaireTemplateAdmin>(`${this.base}/questionnaires/${id}/custom`);
  }

  // ── Public ──────────────────────────────────────────────────────────────

  contact(request: ContactRequest): Observable<unknown> {
    return this.http.post(`${this.base}/public/leads`, request);
  }

  questionnaireInfo(token: string): Observable<QuestionnaireInfo> {
    return this.http.get<QuestionnaireInfo>(`${this.base}/public/questionnaire/${encodeURIComponent(token)}`);
  }

  /** Answers (JSON part) plus the photos and the pose of each one (same order), in one request. */
  submitQuestionnaire(token: string, answers: Questionnaire, photos: { file: File; pose: PhotoPose }[] = []): Observable<void> {
    const fd = new FormData();
    fd.append('questionnaire', new Blob([JSON.stringify(answers)], { type: 'application/json' }));
    photos.forEach((p) => {
      fd.append('photos', p.file, p.file.name);
      fd.append('poses', p.pose);
    });
    return this.http.post<void>(`${this.base}/public/questionnaire/${encodeURIComponent(token)}`, fd);
  }

  activationInfo(token: string): Observable<ActivationInfo> {
    return this.http.get<ActivationInfo>(`${this.base}/public/activation/${encodeURIComponent(token)}`);
  }

  activate(token: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.base}/public/activation/${encodeURIComponent(token)}`, { password });
  }

  // ── Trainer ─────────────────────────────────────────────────────────────

  findAll(status?: LeadStatus | null): Observable<LeadSummary[]> {
    return this.http.get<LeadSummary[]>(`${this.base}/leads`, status ? { params: { status } } : {});
  }

  counts(): Observable<LeadCounts> {
    return this.http.get<LeadCounts>(`${this.base}/leads/counts`);
  }

  findById(id: number): Observable<LeadDetail> {
    return this.http.get<LeadDetail>(`${this.base}/leads/${id}`);
  }

  sendQuestionnaire(id: number, message?: string | null, template?: QuestionnaireTemplateId | null): Observable<LeadDetail> {
    return this.http.post<LeadDetail>(`${this.base}/leads/${id}/questionnaire`, { message: message || null, template: template || null });
  }

  reject(id: number, message?: string | null): Observable<LeadDetail> {
    return this.http.post<LeadDetail>(`${this.base}/leads/${id}/reject`, { message: message || null });
  }

  approve(id: number, request: ApproveLeadRequest): Observable<LeadDetail> {
    return this.http.post<LeadDetail>(`${this.base}/leads/${id}/approve`, request);
  }

  resendActivation(id: number): Observable<void> {
    return this.http.post<void>(`${this.base}/leads/${id}/resend-activation`, {});
  }

  updateNote(id: number, note: string | null): Observable<LeadDetail> {
    return this.http.patch<LeadDetail>(`${this.base}/leads/${id}/note`, { note });
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/leads/${id}`);
  }

  /** Initial questionnaire of a client (null if they didn't come through a request). */
  questionnaireOfClient(clientId: number): Observable<QuestionnaireView | null> {
    return this.http.get<QuestionnaireView | null>(`${this.base}/clients/${clientId}/questionnaire`);
  }

  /** Where the initial questionnaire of a client is (not sent, waiting, answered). */
  clientQuestionnaireStatus(clientId: number): Observable<ClientQuestionnaireStatus> {
    return this.http.get<ClientQuestionnaireStatus>(`${this.base}/clients/${clientId}/questionnaire/status`);
  }

  /** Emails the questionnaire to a client (again, with a new link, if it was waiting). */
  sendClientQuestionnaire(clientId: number, template: QuestionnaireTemplateId, sex?: string | null): Observable<ClientQuestionnaireStatus> {
    return this.http.post<ClientQuestionnaireStatus>(`${this.base}/clients/${clientId}/questionnaire`, { template, sex: sex || null });
  }

  // ── Client ──────────────────────────────────────────────────────────────

  /** The logged-in client still has to answer their initial questionnaire. */
  myQuestionnairePending(): Observable<{ pending: boolean }> {
    return this.http.get<{ pending: boolean }>(`${this.base}/client/questionnaire/pending`);
  }

  /** A fresh link to answer it from the app. */
  myQuestionnaireLink(): Observable<{ path: string }> {
    return this.http.post<{ path: string }>(`${this.base}/client/questionnaire/link`, {});
  }
}
