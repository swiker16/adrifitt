import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { PlannerService } from '../../../core/services/planner.service';
import { NotifyService } from '../../../core/services/notify.service';
import { WEEKDAYS, WeekKind, WeekPlan, WeekSection, weekdayOf } from '../../../shared/models/planner.model';

/**
 * "Mi semana": the client puts each day of its routine (or diet) on a weekday ("los lunes, espalda; los
 * miércoles, descanso"). The app then shows each day the one it chose; "Volver a rotar" undoes it.
 */
@Component({
  selector: 'app-week-editor',
  imports: [MatIconModule, A11yModule],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="modal we" role="dialog" aria-modal="true" aria-labelledby="we-title" (click)="$event.stopPropagation()"
           cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown.escape)="close.emit()">
        <div class="modal-head">
          <h2 id="we-title">Mi semana · {{ kind() === 'rutina' ? 'Rutina' : 'Dieta' }}</h2>
          <button type="button" class="modal-close" (click)="close.emit()" aria-label="Cerrar"><mat-icon aria-hidden="true">close</mat-icon></button>
        </div>
        <div class="modal-body">
          <p class="hint">
            @if (kind() === 'rutina') {
              Elige qué día de tu rutina haces cada día de la semana, y cuándo descansas. Cada día verás el que toca.
            } @else {
              Elige qué día de tu dieta sigues cada día de la semana (por ejemplo, el de entreno los días que entrenas).
            }
          </p>
          <ul class="rows">
            @for (w of weekdays; track w.n; let i = $index) {
              <li class="row" [class.today]="w.n === today">
                <label [for]="'we-' + w.n">{{ w.long }}@if (w.n === today) { <span class="tag">hoy</span> }</label>
                <select [id]="'we-' + w.n" (change)="set(i, $any($event.target).value)">
                  @if (kind() === 'rutina') { <option value="" [selected]="valueOf(i) === ''">Descanso</option> }
                  @for (d of section().days; track d.dayNumber) {
                    <option [value]="'' + d.dayNumber" [selected]="valueOf(i) === '' + d.dayNumber">Día {{ d.dayNumber }} · {{ d.name }}</option>
                  }
                </select>
              </li>
            }
          </ul>
          @if (kind() === 'rutina') {
            <p class="sum" aria-live="polite">{{ trainingDays() }} {{ trainingDays() === 1 ? 'día' : 'días' }} de entreno · {{ 7 - trainingDays() }} de descanso</p>
          }
        </div>
        <div class="modal-foot">
          @if (section().configured) {
            <button type="button" class="btn btn-outline" [disabled]="saving()" (click)="reset()">Volver a rotar los días</button>
          }
          <button type="button" class="btn btn-primary" [disabled]="saving() || (kind() === 'rutina' && trainingDays() === 0)" (click)="save()">
            <mat-icon aria-hidden="true">check</mat-icon>{{ saving() ? 'Guardando…' : 'Guardar mi semana' }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .we { max-width: 480px; }
    .hint { margin: 0 0 12px; font-size: 0.875rem; color: var(--text-muted); line-height: 1.45; }
    .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
    .row { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: 10px; padding: 6px 8px; border-radius: 12px; }
    .row.today { background: var(--brand-50); }
    .row label { font-weight: 600; font-size: 0.875rem; display: flex; align-items: center; gap: 6px; }
    .tag { font-size: 0.6875rem; font-weight: 700; padding: 1px 7px; border-radius: 999px; background: var(--brand); color: #fff; }
    select { width: 100%; min-height: 42px; padding: 0 12px; border-radius: 11px; border: 1px solid var(--border); background: var(--surface);
      color: var(--text); font: inherit; font-size: 0.875rem; }
    select:focus { outline: none; border-color: var(--brand); box-shadow: var(--ring); }
    .sum { margin: 10px 0 0; font-size: 0.8125rem; color: var(--text-muted); }
    @media (max-width: 420px) { .row { grid-template-columns: 92px minmax(0, 1fr); } }
  `,
})
export class WeekEditor implements OnInit {
  private readonly planner = inject(PlannerService);
  private readonly notify = inject(NotifyService);

  readonly kind = input.required<WeekKind>();
  readonly section = input.required<WeekSection>();
  readonly saved = output<WeekPlan>();
  readonly close = output<void>();

  readonly weekdays = WEEKDAYS;
  readonly today = weekdayOf();
  /** Day number per weekday (index 0 = Monday); null = rest. */
  readonly values = signal<(number | null)[]>([]);
  readonly saving = signal(false);
  readonly trainingDays = computed(() => this.values().filter((v) => v != null).length);

  ngOnInit(): void {
    const s = this.section();
    if (s.configured) {
      this.values.set(this.weekdays.map((w) => s.week.find((e) => e.weekday === w.n)?.dayNumber ?? null));
      return;
    }
    // A first proposal: the routine's days from Monday (then rest); the diet's days in turn.
    const days = s.days.map((d) => d.dayNumber);
    this.values.set(this.weekdays.map((_, i) =>
      this.kind() === 'rutina' ? (i < days.length ? days[i] : null) : days.length ? days[i % days.length] : null));
  }

  valueOf(i: number): string {
    const v = this.values()[i];
    return v == null ? '' : String(v);
  }

  set(i: number, value: string): void {
    this.values.update((list) => list.map((v, k) => (k === i ? (value === '' ? null : Number(value)) : v)));
  }

  save(): void {
    this.send(this.values().map((dayNumber, i) => ({ weekday: i + 1, dayNumber })));
  }

  reset(): void {
    this.send([]);
  }

  private send(week: { weekday: number; dayNumber: number | null }[]): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.planner.saveMyWeek(this.kind(), week).subscribe({
      next: (plan) => {
        this.saving.set(false);
        this.notify.success(week.length ? 'Tu semana está guardada.' : 'Vuelves a seguir los días en orden.');
        this.saved.emit(plan);
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo guardar tu semana.');
      },
    });
  }
}
