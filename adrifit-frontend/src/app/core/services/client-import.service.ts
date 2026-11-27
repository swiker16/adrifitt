import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/** A problem of the file; sheet, row and column are null when it is about the whole file. */
export interface ImportIssue { sheet: string | null; row: number | null; column: string | null; message: string; warning: boolean; }

export interface ImportTotals { clients: number; skippedClients: number; routines: number; diets: number; supplements: number; questionnaires: number; }

export interface ImportClientPreview {
  row: number; name: string; email: string; phone: string | null; birthDate: string | null; sex: string | null;
  objective: string | null; plan: string | null; billing: string | null; price: string | null; firstCharge: string | null;
  routine: string | null; diet: string | null; dietStart: string | null; targetWeightKg: number | null; notes: string | null;
  questionnaireToSend: string | null;
  supplements: { name: string; dose: string | null; timing: string | null; time: string | null }[];
  answers: { section: string | null; question: string; answer: string }[];
  /** Already in the app: the row is left out. */
  skipped: boolean;
}

export interface ImportRoutinePreview {
  code: string; name: string; level: string | null; weeks: number | null; exercises: number;
  days: { day: number; name: string | null; exercises: { name: string; muscleGroup: string | null; sets: string[]; notes: string | null }[] }[];
  clients: string[];
}

export interface ImportDietPreview {
  code: string; name: string; objective: string | null; foods: number;
  days: { name: string; kcal: number | null; meals: { name: string; time: string | null; foods: { name: string; quantity: string | null; kcal: number | null; alternatives: string[] }[] }[] }[];
  clients: string[];
}

export interface ImportPreview {
  canImport: boolean;
  errors: ImportIssue[];
  warnings: ImportIssue[];
  totals: ImportTotals;
  clients: ImportClientPreview[];
  routines: ImportRoutinePreview[];
  diets: ImportDietPreview[];
}

export interface ImportResult {
  clients: number; routines: number; diets: number; supplements: number; questionnaires: number; invitesPending: number;
  /** Foods whose kcal the app couldn't calculate ("Dieta: Alimento (motivo)"). */
  macrosNotFound: string[];
}

export type InviteStatus = 'PENDING' | 'SENT' | 'EXPIRED' | 'ACTIVE';

export interface ImportInvite {
  clientId: number; name: string; email: string; plan: string | null; status: InviteStatus;
  importedAt: string; expiresAt: string | null; questionnaire: string | null;
}

export interface ImportInvites { pending: number; clients: ImportInvite[]; }

export interface SendInvitesResult { sent: number; failed: string[]; }

/**
 * Clientes › Importar: the Excel template, its preview and import, and the activation emails of the
 * imported clients («Enviar»). `pending` feeds the notice on Hoy and Clientes.
 */
@Injectable({ providedIn: 'root' })
export class ClientImportService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API_BASE_URL}/trainer/import`;

  /** Imported clients not invited yet (null = not loaded). */
  readonly pending = signal<number | null>(null);

  template(): Observable<Blob> {
    return this.http.get(`${this.base}/template`, { responseType: 'blob' });
  }

  preview(file: File): Observable<ImportPreview> {
    return this.http.post<ImportPreview>(`${this.base}/preview`, this.form(file));
  }

  import(file: File): Observable<ImportResult> {
    return this.http.post<ImportResult>(this.base, this.form(file)).pipe(tap((r) => this.pending.set(r.invitesPending)));
  }

  invites(): Observable<ImportInvites> {
    return this.http.get<ImportInvites>(`${this.base}/invites`).pipe(tap((r) => this.pending.set(r.pending)));
  }

  refreshPending(): void {
    this.http.get<{ pending: number }>(`${this.base}/invites/pending-count`).subscribe({
      next: (r) => this.pending.set(r.pending),
      error: () => this.pending.set(null),
    });
  }

  /** No ids = every imported client not invited yet. */
  send(clientIds: number[], message: string | null): Observable<SendInvitesResult> {
    return this.http.post<SendInvitesResult>(`${this.base}/invites/send`, { clientIds, message });
  }

  private form(file: File): FormData {
    const fd = new FormData();
    fd.append('file', file);
    return fd;
  }
}
