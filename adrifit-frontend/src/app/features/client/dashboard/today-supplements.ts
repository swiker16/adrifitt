import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { PlannerService } from '../../../core/services/planner.service';
import { Supplement } from '../../../shared/models/planner.model';

/** Ticks of today, kept on this phone only (like the theme): a personal checklist, the trainer doesn't see it. */
export function takenKey(userId: number | string, day: Date = new Date()): string {
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  return `adrifit_supps_taken_${userId}_${iso}`;
}

/**
 * "Suplementos de hoy" on the client's panel: what the trainer prescribed, with a tick for each one taken today.
 * Renders nothing when there is no supplementation (or it can't be loaded).
 */
@Component({
  selector: 'app-today-supplements',
  imports: [RouterLink, MatIconModule],
  template: `
    @if (supplements().length) {
      <section class="card ts" aria-labelledby="tsTitle">
        <div class="ts-head">
          <h2 id="tsTitle">Suplementos de hoy</h2>
          <span class="ts-count">{{ takenCount() }} de {{ supplements().length }}</span>
          <a routerLink="/client/supplements" class="ts-link">Ver <mat-icon aria-hidden="true">chevron_right</mat-icon></a>
        </div>
        <ul>
          @for (s of supplements(); track s.id) {
            @let on = taken().has(s.id);
            <li>
              <span class="ts-ic" aria-hidden="true"><mat-icon>medication</mat-icon></span>
              <span class="ts-tx">
                <b>{{ s.name }}@if (s.dose) { · {{ s.dose }}}</b>
                @if (s.timing) { <small>{{ s.timing }}</small> }
              </span>
              <button type="button" class="ts-chk" [class.on]="on" (click)="toggle(s.id)" [attr.aria-pressed]="on"
                [attr.aria-label]="(on ? 'Tomado: ' : 'Marcar como tomado: ') + s.name">
                <mat-icon aria-hidden="true">check</mat-icon>
              </button>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host:empty { display: none; }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 22px; box-shadow: var(--shadow-sm); }
    .ts { padding: 14px 16px 6px; }
    .ts-head { display: flex; align-items: center; gap: 10px;
      h2 { margin: 0; flex: 1; font-size: 1rem; } }
    .ts-count { font-size: 0.78rem; font-weight: 600; color: var(--text-muted); }
    .ts-link { display: inline-flex; align-items: center; font-size: 0.8rem; font-weight: 700; color: var(--brand-fg); text-decoration: none;
      mat-icon { font-size: 18px; width: 18px; height: 18px; } }
    ul { list-style: none; margin: 6px 0 0; padding: 0; }
    li { display: flex; align-items: center; gap: 12px; padding: 9px 0; border-top: 1px solid var(--border); }
    li:first-child { border-top: 0; }
    .ts-ic { width: 38px; height: 38px; border-radius: 12px; flex: none; display: grid; place-items: center;
      background: var(--violet-bg); color: var(--violet);
      mat-icon { font-size: 20px; width: 20px; height: 20px; } }
    .ts-tx { flex: 1; min-width: 0; display: flex; flex-direction: column;
      b { font-size: 0.9rem; }
      small { font-size: 0.76rem; color: var(--text-muted); } }
    .ts-chk { width: 34px; height: 34px; border-radius: 50%; flex: none; display: grid; place-items: center; cursor: pointer;
      border: 2px solid var(--border-strong, var(--border)); background: var(--surface); color: transparent; position: relative;
      transition: background 0.15s, border-color 0.15s;
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
      &::after { content: ''; position: absolute; inset: -6px; }
      &.on { background: var(--success); border-color: var(--success); color: #fff; }
      &:focus-visible { outline: none; box-shadow: var(--ring); } }
  `,
})
export class TodaySupplements implements OnInit {
  private readonly planner = inject(PlannerService);
  private readonly auth = inject(AuthService);

  readonly supplements = signal<Supplement[]>([]);
  readonly taken = signal<Set<number>>(new Set());
  readonly takenCount = computed(() => this.supplements().filter((s) => this.taken().has(s.id)).length);

  private readonly key = takenKey(this.auth.user()?.userId ?? 'anon');

  ngOnInit(): void {
    this.taken.set(this.read());
    this.planner.mySupplements().subscribe({
      next: (list) => this.supplements.set(list),
      error: () => undefined,
    });
  }

  toggle(id: number): void {
    const next = new Set(this.taken());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.taken.set(next);
    try {
      localStorage.setItem(this.key, JSON.stringify([...next]));
    } catch {
      // storage blocked: the ticks last until the page is closed
    }
  }

  private read(): Set<number> {
    try {
      // Ticks of earlier days are of no use: drop them.
      const prefix = this.key.slice(0, this.key.lastIndexOf('_') + 1);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix) && k !== this.key) localStorage.removeItem(k);
      }
      const raw = JSON.parse(localStorage.getItem(this.key) ?? '[]');
      return new Set(Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : []);
    } catch {
      return new Set();
    }
  }
}
