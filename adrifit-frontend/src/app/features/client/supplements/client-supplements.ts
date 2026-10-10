import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { catchError, forkJoin, of } from 'rxjs';
import { PlannerService } from '../../../core/services/planner.service';
import { Reminder, Supplement, SupplementNotes, weekdaysLabel } from '../../../shared/models/planner.model';

/** "Mis suplementos": what the trainer prescribed (dose, when, notes) and a reminder for each one. */
@Component({
  selector: 'app-client-supplements',
  imports: [RouterLink, MatIconModule],
  template: `
    <header class="topbar sp-top">
      <a class="hd-btn" routerLink="/client/dashboard" aria-label="Volver al panel"><mat-icon aria-hidden="true">arrow_back_ios_new</mat-icon></a>
      <div class="sp-title">
        <div class="overline">De tu entrenador</div>
        <h1 class="page-title">Mis suplementos</h1>
      </div>
      <a class="hd-btn" routerLink="/client/reminders" aria-label="Recordatorios" title="Recordatorios"><mat-icon aria-hidden="true">notifications_active</mat-icon></a>
    </header>

    <div class="content">
      <div class="sp">
        @if (loading()) {
          <div class="skeleton sk"></div><div class="skeleton sk"></div>
        } @else if (loadError()) {
          <div class="card empty"><mat-icon>cloud_off</mat-icon><p>No se pudo cargar tu suplementación.</p>
            <button type="button" class="btn btn-outline" (click)="load()">Reintentar</button></div>
        } @else {
          @if (notes(); as n) {
            <section class="card intro" aria-labelledby="sp-intro">
              <h2 id="sp-intro"><mat-icon aria-hidden="true">sticky_note_2</mat-icon>Indicaciones de tu entrenador</h2>
              <p>{{ n }}</p>
            </section>
          }
          @if (!supplements().length) {
            @if (!notes()) {
              <div class="card empty"><mat-icon>medication</mat-icon>
                <p>Tu entrenador todavía no te ha puesto suplementación. Cuando lo haga, la verás aquí y te avisaremos.</p></div>
            }
          } @else {
          <ul class="list">
            @for (s of supplements(); track s.id) {
              @let r = reminderOf(s.id);
              <li class="card sup">
                <div class="sup-head">
                  <span class="ico" aria-hidden="true"><mat-icon>medication</mat-icon></span>
                  <div class="grow">
                    <h2>{{ s.name }}</h2>
                    @if (s.dose || s.timing) {
                      <p class="meta">@if (s.dose) {<b>{{ s.dose }}</b>}@if (s.dose && s.timing) { · }{{ s.timing }}</p>
                    }
                  </div>
                </div>
                @if (s.notes) { <p class="notes">{{ s.notes }}</p> }
                <div class="sup-foot">
                  @if (r) {
                    <a class="rem on" routerLink="/client/reminders">
                      <mat-icon aria-hidden="true">{{ r.enabled ? 'notifications_active' : 'notifications_paused' }}</mat-icon>
                      {{ r.enabled ? 'Te lo recordamos' : 'Recordatorio en pausa' }} · {{ r.time }} · {{ daysLabel(r.weekdays) }}
                    </a>
                  } @else {
                    <a class="rem" routerLink="/client/reminders" [queryParams]="{ suplemento: s.id }">
                      <mat-icon aria-hidden="true">add_alert</mat-icon>Recordármelo@if (s.suggestedTime) { a las {{ s.suggestedTime }}}
                    </a>
                  }
                </div>
              </li>
            }
          </ul>
          }
        }
      </div>
    </div>
  `,
  styles: `
    @use '../../page';
    .sp-top { flex-direction: row; align-items: center; justify-content: flex-start; gap: 12px; }
    .sp-title { flex: 1; min-width: 0; .page-title { margin: 0; } }
    .hd-btn { position: relative; flex-shrink: 0; width: 42px; height: 42px; border-radius: 14px; border: 1px solid var(--border);
      display: grid; place-items: center; background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm);
      mat-icon { font-size: 19px; width: 19px; height: 19px; }
      &:hover { color: var(--brand); border-color: var(--brand-100); background: var(--brand-50); } }
    .sp { display: flex; flex-direction: column; gap: 12px; max-width: 620px; }
    .sk { height: 110px; border-radius: 20px; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 20px; box-shadow: var(--shadow-sm); }
    .empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 28px 20px; text-align: center; color: var(--text-muted);
      > mat-icon { font-size: 30px; width: 30px; height: 30px; color: var(--violet); }
      p { margin: 0; max-width: 380px; line-height: 1.5; } }
    .intro { padding: 16px; display: flex; flex-direction: column; gap: 8px; border-color: var(--violet-bg);
      h2 { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 0.95rem;
        mat-icon { font-size: 20px; width: 20px; height: 20px; color: var(--violet); } }
      p { margin: 0; font-size: 0.9rem; line-height: 1.55; white-space: pre-line; } }
    .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
    .sup { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
    .sup-head { display: flex; align-items: center; gap: 12px; }
    .grow { flex: 1; min-width: 0; }
    .ico { width: 44px; height: 44px; border-radius: 14px; flex: none; display: grid; place-items: center; background: var(--violet-bg); color: var(--violet);
      mat-icon { font-size: 22px; width: 22px; height: 22px; } }
    h2 { margin: 0; font-size: 1.05rem; }
    .meta { margin: 2px 0 0; font-size: 0.875rem; color: var(--text-muted); b { color: var(--text); } }
    .notes { margin: 0; font-size: 0.875rem; line-height: 1.5; color: var(--text); white-space: pre-line; padding: 10px 12px; border-radius: 12px; background: var(--surface-2); }
    .sup-foot { display: flex; }
    .rem { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 12px; border-radius: 11px; text-decoration: none;
      border: 1px dashed var(--brand-400); color: var(--brand-fg); font-size: 0.8125rem; font-weight: 600;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
      &.on { border-style: solid; border-color: var(--border); color: var(--text-muted); } }
  `,
})
export class ClientSupplements implements OnInit {
  private readonly planner = inject(PlannerService);

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly supplements = signal<Supplement[]>([]);
  readonly reminders = signal<Reminder[]>([]);
  readonly notes = signal<string | null>(null);
  readonly daysLabel = weekdaysLabel;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      supplements: this.planner.mySupplements(),
      reminders: this.planner.myReminders().pipe(catchError(() => of([] as Reminder[]))),
      notes: this.planner.mySupplementNotes().pipe(catchError(() => of({ notes: null, updatedAt: null } as SupplementNotes))),
    }).subscribe({
      next: ({ supplements, reminders, notes }) => {
        this.supplements.set(supplements);
        this.reminders.set(reminders);
        this.notes.set(notes.notes);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  reminderOf(supplementId: number): Reminder | undefined {
    return this.reminders().find((r) => r.kind === 'SUPPLEMENT' && r.supplementId === supplementId);
  }
}
