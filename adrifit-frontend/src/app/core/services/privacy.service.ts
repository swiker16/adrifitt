import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';

/** GET /api/public/legal: who is responsible for the data (shown on /privacidad, /aviso-legal, /cookies). */
export interface LegalInfo {
  /** false: the controller's name, tax id, address or e-mail are still missing (set them before going live). */
  configured: boolean;
  ownerName: string | null;
  taxId: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  privacyVersion: string;
  hostingProvider: string;
  emailProvider: string;
  minimumAge: number;
  leadsRetentionMonths: number;
  emailsRetentionMonths: number;
  formerClientsRetentionMonths: number;
}

/** GET /api/privacy/me: what the client accepted and whether he asked to delete his data. */
export interface PrivacyStatus {
  currentVersion: string;
  acceptedVersion: string | null;
  acceptedAt: string | null;
  healthConsentAt: string | null;
  accepted: boolean;
  deletionRequestedAt: string | null;
  /** yyyy-MM-dd: one month after the request (GDPR art. 12.3). */
  deletionDeadline: string | null;
}

/**
 * GDPR from the app: the legal pages' data, the acceptance of the privacy policy (checked once per session by
 * privacyGuard), the client's data download and his request to delete his data.
 */
@Injectable({ providedIn: 'root' })
export class PrivacyService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  private legal$: Observable<LegalInfo> | null = null;
  /** userId whose acceptance is known to be up to date (null: ask the server). */
  private readonly acceptedFor = signal<number | null>(null);

  legalInfo(): Observable<LegalInfo> {
    this.legal$ ??= this.http.get<LegalInfo>(`${this.base}/public/legal`).pipe(
      shareReplay({ bufferSize: 1, refCount: false }),
      catchError((err) => {
        this.legal$ = null;
        throw err;
      }),
    );
    return this.legal$;
  }

  status(): Observable<PrivacyStatus> {
    return this.http.get<PrivacyStatus>(`${this.base}/privacy/me`);
  }

  /**
   * Whether the signed-in client has accepted the current policy. Asked once per session. Only when the server
   * can't be reached at all (offline PWA, status 0) the app is not blocked, and it asks again next time; any other
   * error sends him to the acceptance page, which retries.
   */
  isAccepted(userId: number): Observable<boolean> {
    if (this.acceptedFor() === userId) return of(true);
    return this.status().pipe(
      map((s) => s.accepted),
      tap((ok) => ok && this.acceptedFor.set(userId)),
      catchError((err: { status?: number }) => of(err?.status === 0)),
    );
  }

  accept(userId: number): Observable<PrivacyStatus> {
    return this.http
      .post<PrivacyStatus>(`${this.base}/privacy/me/accept`, { acceptPrivacy: true, healthConsent: true })
      .pipe(tap((s) => s.accepted && this.acceptedFor.set(userId)));
  }

  requestDeletion(reason: string | null): Observable<PrivacyStatus> {
    return this.http.post<PrivacyStatus>(`${this.base}/privacy/me/deletion-request`, { reason: reason?.trim() || null });
  }

  /** ZIP with all the client's data and files. */
  exportData(): Observable<Blob> {
    return this.http.get(`${this.base}/privacy/me/export`, { responseType: 'blob' });
  }

  /** Withdraws the client's review from the website. */
  withdrawTestimonial(): Observable<void> {
    return this.http.delete<void>(`${this.base}/testimonials/me`);
  }

  /** Called on logout / account change. */
  forget(): void {
    this.acceptedFor.set(null);
  }
}
