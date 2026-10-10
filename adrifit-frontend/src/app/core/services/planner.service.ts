import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  Reminder, ReminderRequest, Supplement, SupplementNotes, SupplementRequest, WeekDayEntry, WeekKind, WeekPlan,
} from '../../shared/models/planner.model';
import { API_BASE_URL } from '../config/api.config';

/** The client's week (routine and diet by weekday), its reminders and the supplementation. */
@Injectable({ providedIn: 'root' })
export class PlannerService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;

  // ── Week ──
  myWeek(): Observable<WeekPlan> {
    return this.http.get<WeekPlan>(`${this.base}/client/week-plan`);
  }

  /** The whole week; an empty list goes back to rotating the days. */
  saveMyWeek(kind: WeekKind, week: WeekDayEntry[]): Observable<WeekPlan> {
    return this.http.put<WeekPlan>(`${this.base}/client/week-plan/${kind}`, { week });
  }

  weekOfClient(clientId: number): Observable<WeekPlan> {
    return this.http.get<WeekPlan>(`${this.base}/clients/${clientId}/week-plan`);
  }

  // ── Reminders (client) ──
  myReminders(): Observable<Reminder[]> {
    return this.http.get<Reminder[]>(`${this.base}/client/reminders`);
  }

  createReminder(request: ReminderRequest): Observable<Reminder> {
    return this.http.post<Reminder>(`${this.base}/client/reminders`, request);
  }

  updateReminder(id: number, request: ReminderRequest): Observable<Reminder> {
    return this.http.put<Reminder>(`${this.base}/client/reminders/${id}`, request);
  }

  deleteReminder(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/client/reminders/${id}`);
  }

  // ── Supplements ──
  mySupplements(): Observable<Supplement[]> {
    return this.http.get<Supplement[]>(`${this.base}/client/supplements`);
  }

  supplementsOf(clientId: number): Observable<Supplement[]> {
    return this.http.get<Supplement[]>(`${this.base}/clients/${clientId}/supplements`);
  }

  createSupplement(clientId: number, request: SupplementRequest): Observable<Supplement> {
    return this.http.post<Supplement>(`${this.base}/clients/${clientId}/supplements`, request);
  }

  updateSupplement(clientId: number, id: number, request: SupplementRequest): Observable<Supplement> {
    return this.http.put<Supplement>(`${this.base}/clients/${clientId}/supplements/${id}`, request);
  }

  mySupplementNotes(): Observable<SupplementNotes> {
    return this.http.get<SupplementNotes>(`${this.base}/client/supplements/notes`);
  }

  supplementNotesOf(clientId: number): Observable<SupplementNotes> {
    return this.http.get<SupplementNotes>(`${this.base}/clients/${clientId}/supplements/notes`);
  }

  /** Empty removes it. */
  saveSupplementNotes(clientId: number, notes: string): Observable<SupplementNotes> {
    return this.http.put<SupplementNotes>(`${this.base}/clients/${clientId}/supplements/notes`, { notes });
  }

  deleteSupplement(clientId: number, id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/clients/${clientId}/supplements/${id}`);
  }
}
