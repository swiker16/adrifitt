import { Component, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { PlannerService } from '../../../../core/services/planner.service';
import { NotifyService } from '../../../../core/services/notify.service';
import {
  Supplement, SupplementRequest, WEEKDAYS, WeekPlan, WeekSection,
} from '../../../../shared/models/planner.model';
import { ClientDetailStore } from './client-detail.store';

interface SupplementDraft extends SupplementRequest {
  id: number | null;
}

const EMPTY: SupplementDraft = { id: null, name: '', dose: '', timing: '', notes: '', suggestedTime: '' };
/** Usual moments, to fill "Cuándo" with a tap. */
const TIMINGS = ['En ayunas', 'Con el desayuno', 'Pre-entreno', 'Post-entreno', 'Con la comida', 'Antes de dormir'];

/**
 * "Plan" tab of the client's file, under routine and diet: the week the client organised (which day of
 * the routine / diet on each weekday) and the supplementation the trainer gives it.
 */
@Component({
  selector: 'app-client-plan-extras',
  imports: [FormsModule, MatIconModule],
  template: `
    <div class="grid2">
      <!-- ── Su semana ── -->
      <section class="card card-pad block" id="sec-semana" aria-labelledby="plan-week">
        <div class="card-head"><h2 id="plan-week">Su semana</h2></div>
        <p class="card-sub">Cómo ha repartido {{ firstName() }} tus días por semana en su app.</p>
        @for (row of rows(); track row.label) {
          <div class="wk-row">
            <span class="wk-label"><mat-icon aria-hidden="true">{{ row.icon }}</mat-icon>{{ row.label }}</span>
            @if (!row.section) {
              <span class="subtle">Sin {{ row.label.toLowerCase() }} asignada</span>
            } @else if (!row.section.configured) {
              <span class="subtle">Sigue los días en orden (no ha organizado su semana)</span>
            } @else {
              <ul class="wk-days">
                @for (w of weekdays; track w.n) {
                  @let n = dayOn(row.section, w.n);
                  <li [class.rest]="n == null" [title]="w.long + ': ' + (n == null ? 'descanso' : nameOf(row.section, n))">
                    <b>{{ w.short }}</b><span>{{ n == null ? 'Desc.' : 'D' + n }}</span>
                  </li>
                }
              </ul>
            }
          </div>
        }
      </section>

      <!-- ── Suplementación ── -->
      <section class="card card-pad block" id="sec-suplementos" aria-labelledby="plan-sup">
        <div class="card-head">
          <h2 id="plan-sup">Suplementación</h2>
          @if (!draft()) {
            <button type="button" class="sbtn primary" (click)="startNew()"><mat-icon aria-hidden="true">add</mat-icon>Añadir</button>
          }
        </div>
        <div class="notes-box">
          <label class="f" for="sup-notes">Descripción para {{ firstName() }} <span class="opt">(la verá encima de sus suplementos)</span>
            <textarea id="sup-notes" rows="3" maxlength="2000" [ngModel]="notesText()" (ngModelChange)="notesText.set($event)"
                      placeholder="Ej. Tómalo todo con agua. Si la creatina te sienta mal, avísame y lo ajustamos."></textarea>
          </label>
          @if (notesText().trim() !== savedNotes()) {
            <div class="form-foot">
              <button type="button" class="sbtn ghost" (click)="notesText.set(savedNotes())">Descartar</button>
              <button type="button" class="sbtn primary" [disabled]="savingNotes()" (click)="saveNotes()">
                {{ savingNotes() ? 'Guardando…' : 'Guardar descripción' }}
              </button>
            </div>
          }
        </div>
        @if (loadingSup()) {
          <div class="skeleton sk"></div>
        } @else if (!supplements().length && !draft()) {
          <div class="empty-sm"><mat-icon>medication</mat-icon><p>Sin suplementación. Lo que añadas lo verá en su app y podrá ponerse recordatorios.</p></div>
        } @else {
          <ul class="sups">
            @for (sp of supplements(); track sp.id) {
              @if (draft()?.id !== sp.id) {
                <li class="sup">
                  <span class="tico violet" aria-hidden="true"><mat-icon>medication</mat-icon></span>
                  <div class="grow">
                    <div class="sup-t">{{ sp.name }}@if (sp.dose) { <span class="subtle">· {{ sp.dose }}</span>}</div>
                    <div class="sup-s">{{ sp.timing || 'Sin momento indicado' }}@if (sp.suggestedTime) { · {{ sp.suggestedTime }}}</div>
                    @if (sp.notes) { <div class="sup-n">{{ sp.notes }}</div> }
                  </div>
                  <button type="button" class="sbtn ghost icon" (click)="edit(sp)" [attr.aria-label]="'Editar ' + sp.name"><mat-icon>edit</mat-icon></button>
                </li>
              }
            }
          </ul>
        }
        @if (draft(); as d) {
          <form class="sup-form" (submit)="$event.preventDefault(); save()" novalidate>
            <div class="f2">
              <label class="f">Suplemento *
                <input [(ngModel)]="d.name" name="name" maxlength="120" required placeholder="Ej. Creatina monohidrato" />
              </label>
              <label class="f">Dosis
                <input [(ngModel)]="d.dose" name="dose" maxlength="120" placeholder="Ej. 5 g" />
              </label>
            </div>
            <div class="f2">
              <label class="f">Cuándo
                <input [(ngModel)]="d.timing" name="timing" maxlength="120" list="sup-timings" placeholder="Ej. Con el desayuno" />
              </label>
              <label class="f">Hora sugerida <span class="opt">(para su recordatorio)</span>
                <input [(ngModel)]="d.suggestedTime" name="time" type="time" />
              </label>
            </div>
            <datalist id="sup-timings">@for (t of timings; track t) { <option [value]="t"></option> }</datalist>
            <label class="f">Notas
              <textarea [(ngModel)]="d.notes" name="notes" rows="2" maxlength="1000" placeholder="Ej. Con agua; los días de descanso también."></textarea>
            </label>
            <div class="form-foot">
              @if (d.id != null) {
                @if (confirmDelete()) {
                  <button type="button" class="sbtn danger" [disabled]="saving()" (click)="remove(d.id)">Sí, quitar</button>
                } @else {
                  <button type="button" class="sbtn ghost del" (click)="confirmDelete.set(true)"><mat-icon aria-hidden="true">delete</mat-icon>Quitar</button>
                }
              }
              <button type="button" class="sbtn ghost" (click)="draft.set(null)">Cancelar</button>
              <button type="submit" class="sbtn primary" [disabled]="saving() || !d.name.trim()">
                {{ saving() ? 'Guardando…' : d.id == null ? 'Añadir' : 'Guardar' }}
              </button>
            </div>
            @if (d.id == null) { <p class="hint">Le llegará un aviso con lo que has añadido.</p> }
          </form>
        }
      </section>
    </div>
  `,
  styles: `
    @use '../../../page';
    @use 'detail';
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; align-items: start; }
    @container plan (max-width: 860px) { .grid2 { grid-template-columns: minmax(0, 1fr); } }
    .block { display: flex; flex-direction: column; gap: 12px; scroll-margin-top: 16px; }
    .card-sub { margin: -6px 0 0; }
    .subtle { color: var(--text-subtle); font-size: 0.8125rem; }
    .wk-row { display: flex; flex-direction: column; gap: 6px; }
    .wk-label { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 0.8125rem; color: var(--text-muted);
      mat-icon { font-size: 17px; width: 17px; height: 17px; color: var(--brand); } }
    .wk-days { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 5px; }
    .wk-days li { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 2px; border-radius: 10px;
      background: var(--brand-50); color: var(--brand-fg); font-size: 0.75rem;
      b { font-size: 0.7rem; color: var(--text-muted); } }
    .wk-days li.rest { background: var(--ink-100); color: var(--text-subtle); }
    .sk { height: 64px; border-radius: 14px; }
    .sups { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
    .sup { display: flex; align-items: flex-start; gap: 12px; padding: 8px 0; }
    .sup + .sup { border-top: 1px solid var(--border); }
    .tico { width: 38px; height: 38px; border-radius: 12px; flex: none; display: grid; place-items: center;
      mat-icon { font-size: 20px; width: 20px; height: 20px; }
      &.violet { background: var(--violet-bg); color: var(--violet); } }
    .grow { flex: 1; min-width: 0; }
    .sup-t { font-weight: 600; font-size: 0.9rem; }
    .sup-s { font-size: 0.8rem; color: var(--text-muted); margin-top: 1px; }
    .sup-n { font-size: 0.8rem; color: var(--text); margin-top: 4px; white-space: pre-line; }
    .sup-form { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: var(--radius-md); border: 1px dashed var(--border-strong); background: var(--surface-2); }
    .f2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    @container plan (max-width: 520px) { .f2 { grid-template-columns: minmax(0, 1fr); } }
    .f { display: flex; flex-direction: column; gap: 4px; font-size: 0.78rem; font-weight: 600; color: var(--text-muted);
      input, textarea { width: 100%; min-height: 38px; padding: 0 11px; border-radius: 11px; border: 1px solid var(--border); background: var(--surface);
        color: var(--text); font: inherit; font-size: 0.875rem; font-weight: 400; outline: none;
        &:focus { border-color: var(--brand); box-shadow: var(--ring); } }
      textarea { padding: 8px 11px; resize: vertical; } }
    .opt { font-weight: 500; color: var(--text-subtle); }
    .form-foot { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
    .del { margin-right: auto; }
    .hint { margin: 0; font-size: 0.75rem; color: var(--text-subtle); }
    .notes-box { display: flex; flex-direction: column; gap: 8px; }
  `,
})
export class PlanExtras {
  readonly s = inject(ClientDetailStore);
  private readonly planner = inject(PlannerService);
  private readonly notify = inject(NotifyService);

  readonly weekdays = WEEKDAYS;
  readonly timings = TIMINGS;
  readonly week = signal<WeekPlan | null>(null);
  readonly supplements = signal<Supplement[]>([]);
  readonly loadingSup = signal(true);
  readonly draft = signal<SupplementDraft | null>(null);
  readonly saving = signal(false);
  readonly confirmDelete = signal(false);
  /** Description of the supplementation as a whole: what is typed and what is saved. */
  readonly notesText = signal('');
  readonly savedNotes = signal('');
  readonly savingNotes = signal(false);

  constructor() {
    effect(() => {
      const id = this.s.clientId();
      if (id) untracked(() => this.load(id));
    });
  }

  firstName(): string {
    return this.s.client()?.firstName ?? 'el cliente';
  }

  rows(): { label: string; icon: string; section: WeekSection | null }[] {
    const w = this.week();
    return [
      { label: 'Rutina', icon: 'fitness_center', section: w?.workout ?? null },
      { label: 'Dieta', icon: 'restaurant', section: w?.diet ?? null },
    ];
  }

  dayOn(section: WeekSection, weekday: number): number | null {
    return section.week.find((e) => e.weekday === weekday)?.dayNumber ?? null;
  }

  nameOf(section: WeekSection, n: number): string {
    return section.days.find((d) => d.dayNumber === n)?.name ?? 'Día ' + n;
  }

  private load(clientId: number): void {
    this.planner.weekOfClient(clientId).subscribe({ next: (w) => this.week.set(w), error: () => this.week.set(null) });
    this.planner.supplementNotesOf(clientId).subscribe({
      next: (n) => {
        this.savedNotes.set(n.notes ?? '');
        this.notesText.set(n.notes ?? '');
      },
      error: () => undefined,
    });
    this.loadingSup.set(true);
    this.planner.supplementsOf(clientId).subscribe({
      next: (list) => {
        this.supplements.set(list);
        this.loadingSup.set(false);
      },
      error: (err) => {
        this.loadingSup.set(false);
        this.notify.error(err, 'No se pudo cargar la suplementación.');
      },
    });
  }

  saveNotes(): void {
    const clientId = this.s.clientId();
    if (!clientId || this.savingNotes()) return;
    this.savingNotes.set(true);
    this.planner.saveSupplementNotes(clientId, this.notesText().trim()).subscribe({
      next: (n) => {
        this.savedNotes.set(n.notes ?? '');
        this.notesText.set(n.notes ?? '');
        this.savingNotes.set(false);
        this.notify.success(n.notes ? `Descripción guardada. ${this.firstName()} la verá en su app.` : 'Descripción quitada.');
      },
      error: (err) => {
        this.savingNotes.set(false);
        this.notify.error(err, 'No se pudo guardar la descripción.');
      },
    });
  }

  startNew(): void {
    this.confirmDelete.set(false);
    this.draft.set({ ...EMPTY });
  }

  edit(sp: Supplement): void {
    this.confirmDelete.set(false);
    this.draft.set({ id: sp.id, name: sp.name, dose: sp.dose ?? '', timing: sp.timing ?? '', notes: sp.notes ?? '', suggestedTime: sp.suggestedTime ?? '' });
  }

  save(): void {
    const d = this.draft();
    const clientId = this.s.clientId();
    if (!d || !clientId || !d.name.trim() || this.saving()) return;
    this.saving.set(true);
    const request: SupplementRequest = { name: d.name.trim(), dose: d.dose, timing: d.timing, notes: d.notes, suggestedTime: d.suggestedTime || null };
    const call = d.id == null ? this.planner.createSupplement(clientId, request) : this.planner.updateSupplement(clientId, d.id, request);
    call.subscribe({
      next: (saved) => {
        this.supplements.update((list) => (d.id == null ? [...list, saved] : list.map((x) => (x.id === saved.id ? saved : x))));
        this.saving.set(false);
        this.draft.set(null);
        this.notify.success(d.id == null ? `Añadido. ${this.firstName()} lo verá en su app.` : 'Suplemento guardado.');
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo guardar el suplemento.');
      },
    });
  }

  remove(id: number): void {
    const clientId = this.s.clientId();
    if (!clientId || this.saving()) return;
    this.saving.set(true);
    this.planner.deleteSupplement(clientId, id).subscribe({
      next: () => {
        this.supplements.update((list) => list.filter((x) => x.id !== id));
        this.saving.set(false);
        this.draft.set(null);
        this.notify.success('Suplemento quitado.');
      },
      error: (err) => {
        this.saving.set(false);
        this.notify.error(err, 'No se pudo quitar el suplemento.');
      },
    });
  }
}
