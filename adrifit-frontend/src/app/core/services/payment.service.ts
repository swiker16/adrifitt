import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  BizumPaymentRequest,
  CardPaymentRequest,
  CreatePaymentRequest,
  Payment,
  PaymentStatus,
  PaymentSummary,
  BankDetails,
  DailyJobLastRun,
  PaymentMethods,
  PaymentReminder,
  RemindResult,
} from '../../shared/models/payment.model';
import { API_BASE_URL } from '../config/api.config';

@Injectable({ providedIn: 'root' })
export class PaymentService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  // ── Trainer ─────────────────────────────────────────────────────────────

  findAll(filters: { status?: PaymentStatus | null; clientId?: number | null } = {}): Observable<Payment[]> {
    let params = new HttpParams();
    if (filters.status) params = params.set('status', filters.status);
    if (filters.clientId) params = params.set('clientId', filters.clientId);
    return this.http.get<Payment[]>(`${this.base}/payments`, { params });
  }

  summary(): Observable<PaymentSummary> {
    return this.http.get<PaymentSummary>(`${this.base}/payments/summary`);
  }

  create(request: CreatePaymentRequest): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments`, request);
  }

  /** Methods clients can pay with from the app (only transfer without a real gateway). */
  methods(): Observable<PaymentMethods> {
    return this.http.get<PaymentMethods>(`${this.base}/payments/methods`);
  }

  /** Trainer's account where clients pay by bank transfer. */
  bankDetails(): Observable<BankDetails> {
    return this.http.get<BankDetails>(`${this.base}/payments/bank-details`);
  }

  updateBankDetails(details: { holder: string; iban: string; bankName?: string | null }): Observable<BankDetails> {
    return this.http.put<BankDetails>(`${this.base}/payments/bank-details`, details);
  }

  /** The trainer confirms the client's transfer has arrived. */
  markTransferPaid(id: number, notes?: string): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/${id}/transfer`, { notes: notes || null });
  }

  markCashPaid(id: number, notes?: string): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/${id}/cash`, { notes: notes || null });
  }

  cancel(id: number): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/${id}/cancel`, {});
  }

  refund(id: number): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/${id}/refund`, {});
  }

  /** Reminds the client now (push and e-mail); once per charge and day. */
  remind(id: number): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/${id}/remind`, {});
  }

  /** "Recordar a los N": the ones that can't be reminded now come back in `skipped`. */
  remindMany(ids: number[]): Observable<RemindResult> {
    return this.http.post<RemindResult>(`${this.base}/payments/remind`, { ids });
  }

  /** Reminders the client got about a charge (automatic and manual), newest first. */
  reminders(id: number): Observable<PaymentReminder[]> {
    return this.http.get<PaymentReminder[]>(`${this.base}/payments/${id}/reminders`);
  }

  /** When the daily job (renewals) last ran and at what time it runs every day. */
  lastDailyRun(): Observable<DailyJobLastRun> {
    return this.http.get<DailyJobLastRun>(`${this.base}/jobs/daily/last`);
  }

  findForClient(clientId: number): Observable<Payment[]> {
    return this.http.get<Payment[]>(`${this.base}/clients/${clientId}/payments`);
  }

  // ── Client ──────────────────────────────────────────────────────────────

  findMine(): Observable<Payment[]> {
    return this.http.get<Payment[]>(`${this.base}/payments/me`);
  }

  /** The client says it has made the bank transfer. */
  notifyTransfer(id: number): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/me/${id}/transfer-sent`, {});
  }

  /** Card and Bizum: only when `methods()` lists them (refused with 409 without a real gateway). */
  payWithCard(id: number, request: CardPaymentRequest): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/me/${id}/card`, request);
  }

  payWithBizum(id: number, request: BizumPaymentRequest): Observable<Payment> {
    return this.http.post<Payment>(`${this.base}/payments/me/${id}/bizum`, request);
  }
}
