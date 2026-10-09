import { CdkDrag, CdkDragPlaceholder, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, computed, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** An exercise already used in the trainer's routines (name, its usual muscle group and in how many). */
export interface CatalogItem {
  key: string;
  name: string;
  muscleGroup: string | null;
  /** Routines that use it. */
  uses: number;
}

/** Lower case and without accents: "Bíceps" finds "biceps". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLocaleLowerCase('es').trim();
}

/** Every word in the name or the muscle group. */
export function matchesCatalog(item: CatalogItem, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(`${item.name} ${item.muscleGroup ?? ''}`);
  return words.every((w) => hay.includes(w));
}

/** How many are drawn at once (the rest with the search). */
const SHOWN = 120;

/**
 * Exercise catalogue of the routine editor: the exercises of the trainer's routines, searchable. A tap
 * (or Enter) adds one to the open day; on a computer it can also be dragged into the list (`ex-list`).
 */
@Component({
  selector: 'app-exercise-catalog',
  imports: [MatIconModule, CdkDropList, CdkDrag, CdkDragPlaceholder],
  template: `
    <div class="cat-h">
      <div class="cat-t">
        <h3 id="cat-title">Ejercicios</h3>
        <p class="cat-sub">De tus rutinas · añade a <b>{{ target() }}</b></p>
      </div>
      @if (items().length) { <span class="cat-n" title="Ejercicios distintos en tus rutinas">{{ items().length }}</span> }
    </div>
    @if (items().length) {
      <label class="cat-search">
        <mat-icon aria-hidden="true">search</mat-icon>
        <input type="search" autocomplete="off" placeholder="Buscar ejercicio o músculo" aria-label="Buscar en el catálogo de ejercicios"
               [value]="query()" (input)="query.set($any($event.target).value)">
      </label>
    }
    <ul class="cat-list" cdkDropList id="ex-catalog" cdkDropListSortingDisabled [cdkDropListConnectedTo]="['ex-list']"
        aria-labelledby="cat-title">
      @for (it of shown(); track it.key) {
        <li class="li-wrap" cdkDrag [cdkDragData]="it" [cdkDragStartDelay]="{ touch: 400, mouse: 0 }"
            (cdkDragStarted)="dragging = true" (cdkDragEnded)="dragEnded()">
          <button type="button" class="li" (click)="pick(it)" [title]="'Añadir a ' + target() + ' (o arrástralo a la lista)'">
            <span class="li-ic" aria-hidden="true"><mat-icon>fitness_center</mat-icon></span>
            <span class="li-txt">
              <span class="li-t">{{ it.name }}</span>
              <span class="li-s">{{ it.muscleGroup || 'Sin grupo' }} · en {{ it.uses }} {{ it.uses === 1 ? 'rutina' : 'rutinas' }}</span>
            </span>
            <mat-icon class="li-add" aria-hidden="true">add</mat-icon>
            <span class="sr-only">Añadir a {{ target() }}</span>
          </button>
          <div class="li-ph" *cdkDragPlaceholder><mat-icon aria-hidden="true">add</mat-icon>{{ it.name }}</div>
        </li>
      } @empty {
        <li class="cat-empty">
          @if (!loaded()) {
            Cargando ejercicios…
          } @else if (items().length) {
            Ninguno coincide con «{{ query() }}». Escríbelo en «Añadir ejercicio».
          } @else {
            Aquí saldrán los ejercicios de tus rutinas para añadirlos con un toque.
          }
        </li>
      }
    </ul>
    @if (more() > 0) { <p class="cat-more">Y {{ more() }} más: búscalos por nombre o músculo.</p> }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; padding: 16px; min-height: 0; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .cat-h { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
    .cat-t { min-width: 0; }
    h3 { font-size: 0.9375rem; font-weight: 700; letter-spacing: -0.02em; }
    .cat-sub { margin: 2px 0 0; font-size: 0.75rem; color: var(--text-subtle); line-height: 1.4; }
    .cat-sub b { color: var(--text); font-weight: 600; }
    .cat-n {
      flex: none; padding: 2px 9px; border-radius: 999px; background: var(--ink-100); color: var(--text-muted);
      font-size: 0.71875rem; font-weight: 700; line-height: 1.5;
    }
    .cat-search {
      position: relative; display: block;
      mat-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); font-size: 18px; width: 18px; height: 18px; color: var(--text-subtle); pointer-events: none; }
      input {
        width: 100%; height: 36px; padding: 0 10px 0 34px; border-radius: 11px; border: 1px solid var(--border); outline: none;
        background: var(--surface); color: var(--text); font: inherit; font-size: 0.8125rem; transition: border-color 0.2s, box-shadow 0.2s;
        &::placeholder { color: var(--text-subtle); }
        &:hover { border-color: var(--ink-300); }
        &:focus { border-color: var(--brand); box-shadow: var(--ring); }
      }
    }
    .cat-list {
      list-style: none; margin: 0 -4px; padding: 0 4px; display: flex; flex-direction: column; gap: 6px;
      min-height: 0; overflow-y: auto; overscroll-behavior: contain;
    }
    .li-wrap { border-radius: 12px; }
    .li {
      display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 8px; border-radius: 12px; cursor: pointer;
      border: 1px solid var(--border); background: var(--surface); color: var(--text); font: inherit; text-align: left;
      transition: border-color 0.15s, background 0.15s;
      &:hover, &:focus-visible { border-color: var(--brand-100); background: var(--brand-50); .li-add { color: var(--brand-fg); } }
    }
    .li-ic {
      width: 30px; height: 30px; border-radius: 9px; flex: none; display: grid; place-items: center;
      background: var(--ink-100); color: var(--text-subtle);
      mat-icon { font-size: 17px; width: 17px; height: 17px; }
    }
    .li-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; }
    .li-t { font-weight: 600; font-size: 0.8125rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .li-s { font-size: 0.71875rem; color: var(--text-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .li-add { flex: none; font-size: 20px; width: 20px; height: 20px; color: var(--text-subtle); transition: color 0.15s; }
    /* Where it lands in the exercise list while dragging */
    .li-ph {
      display: flex; align-items: center; gap: 8px; min-height: 48px; margin: 6px 10px; padding: 0 14px; border-radius: 12px;
      border: 1.5px dashed var(--brand-400); background: var(--brand-50); color: var(--brand-fg); font-size: 0.8125rem; font-weight: 700;
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
    }
    .li-wrap.cdk-drag-preview { box-shadow: var(--shadow-lg); border-radius: 12px; .li { border-color: var(--brand-100); } }
    .cat-empty { padding: 10px 4px; font-size: 0.8125rem; color: var(--text-muted); line-height: 1.45; }
    .cat-more { margin: 0; font-size: 0.71875rem; color: var(--text-subtle); }
    @media (pointer: coarse) {
      .cat-search input { height: 44px; }
      .li { min-height: 52px; }
    }
  `,
})
export class ExerciseCatalog {
  readonly items = input<CatalogItem[]>([]);
  readonly loaded = input(false);
  /** Where a pick goes: "Día 1 · Torso A". */
  readonly target = input('el día');
  readonly add = output<CatalogItem>();

  readonly query = signal('');
  private readonly matches = computed(() => this.items().filter((it) => matchesCatalog(it, this.query())));
  readonly shown = computed(() => this.matches().slice(0, SHOWN));
  readonly more = computed(() => this.matches().length - this.shown().length);

  /** A drag that ends on the same button would also click it. */
  dragging = false;

  dragEnded(): void {
    setTimeout(() => (this.dragging = false), 120);
  }

  pick(it: CatalogItem): void {
    if (this.dragging) return;
    this.add.emit(it);
  }
}
