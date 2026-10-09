import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { PaymentMethod } from '../../shared/models/payment.model';

/** Landing: spots left this month (null = no count shown) and the payment methods clients can really use. */
export interface PublicAvailability {
  openSpots: number | null;
  paymentMethods: PaymentMethod[];
}

/**
 * Trainer (Ajustes): spots left now, the number set, website requests accepted since then (each one
 * takes a spot) and when it was set. All empty when not set or set in a previous month.
 */
export interface TrainerAvailability {
  openSpots: number | null;
  setTo: number | null;
  acceptedSince: number;
  setAt: string | null;
}

@Injectable({ providedIn: 'root' })
export class AvailabilityService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  /** Public (no auth). */
  findPublic(): Observable<PublicAvailability> {
    return this.http.get<PublicAvailability>(`${this.base}/public/availability`);
  }

  findForTrainer(): Observable<TrainerAvailability> {
    return this.http.get<TrainerAvailability>(`${this.base}/trainer/availability`);
  }

  /** `null` hides the count on the landing. Not allowed from the test account (409). */
  update(openSpots: number | null): Observable<TrainerAvailability> {
    return this.http.put<TrainerAvailability>(`${this.base}/trainer/availability`, { openSpots });
  }
}
