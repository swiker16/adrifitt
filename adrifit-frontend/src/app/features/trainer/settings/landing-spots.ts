import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { AvailabilityService, TrainerAvailability } from '../../../core/services/availability.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage } from '../../../shared/utils/download';

/**
 * "Plazas del mes" card of the trainer's settings: the number the public landing shows
 * ("Plazas abiertas en octubre · quedan 4"). Every website request accepted afterwards takes one;
 * from the 1st of next month the landing shows no count until it is set again.
 */
@Component({
  selector: 'app-landing-spots',
  imports: [ReactiveFormsModule, MatIconModule, DatePipe],
  template: `
    <section class="block" aria-labelledby="spots-title">
      <header class="block-head">
        <div class="ico"><mat-icon>event_available</mat-icon></div>
        <div>
          <h3 id="spots-title">Plazas del mes en la web</h3>
          <p>Se ven en la portada. Cada solicitud que aceptas resta una; el día 1 se borran solas.</p>
        </div>
      </header>

      @if (loadError()) {
        <div class="alert error" role="alert"><mat-icon>error</mat-icon><span>{{ loadError() }}</span></div>
      } @else if (state(); as s) {
        <div class="now" aria-live="polite">
          @if (s.openSpots === null) {
            <mat-icon class="dot off" aria-hidden="true">radio_button_unchecked</mat-icon>
            <span>Sin número: la web dice <b>«Plazas abiertas este mes»</b>.</span>
          } @else {
            <mat-icon class="dot" [class.full]="s.openSpots === 0" aria-hidden="true">circle</mat-icon>
            <span>
              @if (s.openSpots === 0) {
                <b>Completas</b> en {{ monthName }}: la web lo dice y deja pedir plaza igual.
              } @else if (s.acceptedSince > 0) {
                {{ s.openSpots === 1 ? 'Queda' : 'Quedan' }} <b>{{ s.openSpots }} de {{ s.setTo }}</b>: {{ s.acceptedSince }}
                {{ s.acceptedSince === 1 ? 'solicitud aceptada' : 'solicitudes aceptadas' }} desde el {{ s.setAt | date: "d 'de' MMMM" }}.
              } @else {
                La web dice <b>«{{ s.openSpots === 1 ? 'queda' : 'quedan' }} {{ s.openSpots }}»</b> en {{ monthName }}.
              }
            </span>
          }
        </div>
      }

      @if (isTest()) {
        <div class="alert info"><mat-icon>info</mat-icon><span>En la cuenta de pruebas solo puedes verlas: las cambia el entrenador real.</span></div>
      } @else {
        <form class="row" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="field">
            <label for="spots-input">Plazas libres este mes</label>
            <input id="spots-input" type="number" inputmode="numeric" min="0" max="99" step="1" formControlName="spots"
                   [attr.aria-invalid]="spots.invalid && spots.touched" aria-describedby="spots-hint" />
            <span id="spots-hint" class="hint">De 0 a 99. Vacío o «Quitar número»: la web no muestra cuántas quedan.</span>
          </div>
          <div class="actions">
            <button type="submit" class="btn btn-primary" [disabled]="saving()">
              <mat-icon>save</mat-icon> {{ saving() ? 'Guardando…' : 'Guardar' }}
            </button>
            @if (isSet()) {
              <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="clear()">Quitar número</button>
            }
          </div>
        </form>
        @if (saveError()) { <div class="alert error" role="alert"><mat-icon>error</mat-icon><span>{{ saveError() }}</span></div> }
      }
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .block { padding: 20px; display: grid; gap: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-sm); }
    .block-head { display: flex; gap: 14px; align-items: center; }
    .block-head h3 { margin: 0; font-size: 1.05rem; }
    .block-head p { margin: 2px 0 0; color: var(--text-muted); font-size: 0.9rem; }
    .ico { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; background: var(--brand-50); color: var(--brand); flex-shrink: 0; }
    .alert { margin: 0; }
    .now {
      display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 12px;
      background: var(--ink-50); border: 1px solid var(--border); font-size: 0.92rem; color: var(--text-muted);
      b { color: var(--text); }
    }
    .dot { font-size: 12px; width: 12px; height: 12px; flex-shrink: 0; color: var(--success); }
    .dot.full { color: var(--warning); }
    .dot.off { color: var(--text-subtle); }
    .row { display: grid; gap: 14px; }
    .field input { max-width: 160px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    @media (min-width: 641px) {
      .row { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 14px 18px; }
      .row .field { flex: 0 1 300px; }
      .actions { padding-top: 26px; }
    }
    @media (max-width: 640px) {
      .block { padding: 16px; }
      .field input { max-width: none; }
      .actions .btn { flex: 1 1 auto; }
    }
  `,
})
export class LandingSpots {
  private readonly service = inject(AvailabilityService);
  private readonly notify = inject(NotifyService);
  private readonly auth = inject(AuthService);

  readonly isTest = this.auth.isTestAccount;
  readonly state = signal<TrainerAvailability | null>(null);
  readonly loadError = signal<string | null>(null);
  readonly saveError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly spots = new FormControl<number | null>(null, [Validators.min(0), Validators.max(99)]);
  readonly form = new FormGroup({ spots: this.spots });
  readonly monthName = new Intl.DateTimeFormat('es-ES', { month: 'long', timeZone: 'Europe/Madrid' }).format(new Date());
  readonly isSet = computed(() => this.state()?.openSpots != null);

  constructor() {
    this.service.findForTrainer().subscribe({
      next: (s) => this.apply(s),
      error: (err) => this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar las plazas del mes.')),
    });
  }

  save(): void {
    this.saveError.set(null);
    const raw = this.spots.value;
    const value = raw === null || (raw as unknown) === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 99)) {
      this.spots.markAsTouched();
      this.saveError.set('Indica un número entero de 0 a 99.');
      return;
    }
    this.send(value, value === null ? 'Número quitado de la web' : 'Plazas guardadas');
  }

  clear(): void {
    this.saveError.set(null);
    this.send(null, 'Número quitado de la web');
  }

  private send(value: number | null, done: string): void {
    this.saving.set(true);
    this.service.update(value).subscribe({
      next: (s) => {
        this.saving.set(false);
        this.apply(s);
        this.notify.success(done);
      },
      error: (err) => {
        this.saving.set(false);
        this.saveError.set(apiErrorMessage(err, 'No se pudieron guardar las plazas.'));
      },
    });
  }

  private apply(s: TrainerAvailability): void {
    this.state.set(s);
    this.loadError.set(null);
    this.spots.setValue(s.openSpots);
    this.spots.markAsUntouched();
  }
}
