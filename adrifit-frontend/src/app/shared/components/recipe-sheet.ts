import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, input, output } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { Recipe } from '../models/recipe.model';
import { amount, minutes } from '../utils/recipe-format';
import { SecureImg } from './secure-img';

/**
 * A recipe as the client reads it while cooking: photo, kcal and macros per serving, the ingredients
 * (never the brand nor the supermarket) and the numbered steps. Bottom sheet on phones, dialog on wide
 * screens (global .modal styles); Escape and the backdrop close it, Tab stays inside, and the focus goes
 * back to the card that opened it.
 */
@Component({
  selector: 'app-recipe-sheet',
  imports: [DecimalPipe, MatIconModule, SecureImg],
  template: `
    @let r = recipe();
    <div class="modal-backdrop" (click)="closed.emit()">
      <div class="modal rs" role="dialog" aria-modal="true" aria-labelledby="rs-title" tabindex="-1"
           (click)="$event.stopPropagation()" (keydown)="onKey($event)">
        <div class="rs-hero" [class.nophoto]="!r.photoUrl">
          @if (r.photoUrl) {
            <app-secure-img [src]="r.photoUrl" [alt]="'Foto de ' + r.name" />
          } @else {
            <mat-icon aria-hidden="true">restaurant</mat-icon>
          }
          <button type="button" class="modal-close rs-close" aria-label="Cerrar" (click)="closed.emit()">
            <mat-icon aria-hidden="true">close</mat-icon>
          </button>
        </div>

        <div class="rs-body">
          @if (context()) { <div class="rs-ctx">{{ context() }}</div> }
          <h2 id="rs-title">{{ r.name }}</h2>
          @if (facts(); as f) { <p class="rs-facts">{{ f }}</p> }
          @if (r.description) { <p class="rs-desc">{{ r.description }}</p> }

          @if (r.perServing.calories || r.perServing.protein) {
            <div class="rs-mac" role="group" aria-label="Por ración">
              <div class="kc"><b>{{ r.perServing.calories | number: '1.0-0' }}</b><small>kcal / ración</small></div>
              <div><b>{{ r.perServing.protein | number: '1.0-0' }} g</b><small>Proteína</small></div>
              <div><b>{{ r.perServing.carbs | number: '1.0-0' }} g</b><small>Hidratos</small></div>
              <div><b>{{ r.perServing.fat | number: '1.0-0' }} g</b><small>Grasas</small></div>
            </div>
          }

          @if (r.ingredients.length) {
            <h3>Ingredientes@if (r.servings > 1) { <small>para {{ r.servings }} raciones</small>}</h3>
            <ul class="rs-ing">
              @for (i of r.ingredients; track i.id) {
                <li><span class="q">{{ amt(i.quantity, i.unit) }}</span><span class="n">{{ i.foodName }}</span></li>
              }
            </ul>
          }

          @if (r.steps.length) {
            <h3>Pasos</h3>
            <ol class="rs-steps">
              @for (s of r.steps; track $index) {
                <li><span class="sn" aria-hidden="true">{{ $index + 1 }}</span><p>{{ s }}</p></li>
              }
            </ol>
          }

          <p class="rs-note">Es una opción que te propone tu entrenador para esta comida. Valores orientativos.</p>
        </div>
      </div>
    </div>
  `,
  styles: `
    .rs { max-width: 520px; padding: 0; outline: none; }
    .rs-hero {
      position: relative; aspect-ratio: 16 / 9; background: var(--warning-bg); color: var(--warning);
      display: grid; place-items: center;
      app-secure-img { position: absolute; inset: 0; }
      > mat-icon { font-size: 44px; width: 44px; height: 44px; opacity: 0.7; }
      &.nophoto { aspect-ratio: auto; height: 96px; }
    }
    .rs-close { position: absolute; top: 12px; right: 12px; background: var(--surface); box-shadow: var(--shadow-sm); }
    .rs-close mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .rs-body { padding: 16px 22px 24px; }
    .rs-ctx { font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--warning-fg); }
    h2 { margin: 2px 0 0; font-size: 1.3rem; letter-spacing: -0.02em; overflow-wrap: anywhere; }
    .rs-facts { margin: 4px 0 0; font-size: 0.84rem; color: var(--text-muted); }
    .rs-desc { margin: 10px 0 0; font-size: 0.9rem; line-height: 1.5; color: var(--text); }
    .rs-mac {
      display: grid; grid-template-columns: 1.3fr repeat(3, 1fr); gap: 6px; margin-top: 14px;
      div { display: flex; flex-direction: column; padding: 8px 10px; border-radius: 12px; background: var(--surface-2); min-width: 0; }
      b { font-size: 0.95rem; }
      small { font-size: 0.7rem; color: var(--text-subtle); }
      .kc { background: var(--brand-50); }
      .kc b { font-size: 1.15rem; color: var(--brand-fg); }
    }
    h3 { margin: 18px 0 8px; font-size: 0.95rem; display: flex; align-items: baseline; gap: 8px; }
    h3 small { font-size: 0.75rem; font-weight: 500; color: var(--text-subtle); }
    .rs-ing { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .rs-ing li { display: flex; gap: 12px; padding: 7px 0; border-bottom: 1px solid var(--border); font-size: 0.9rem; }
    .rs-ing li:last-child { border-bottom: 0; }
    .rs-ing .q { flex: none; min-width: 64px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .rs-ing .n { min-width: 0; overflow-wrap: anywhere; }
    .rs-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .rs-steps li { display: flex; gap: 10px; }
    .rs-steps .sn {
      flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
      background: var(--info-bg); color: var(--info-fg); font-size: 0.75rem; font-weight: 700;
    }
    .rs-steps p { margin: 2px 0 0; font-size: 0.9rem; line-height: 1.5; overflow-wrap: anywhere; }
    .rs-note { margin: 18px 0 0; font-size: 0.75rem; color: var(--text-subtle); }
    @media (max-width: 640px) {
      .rs-body { padding-bottom: calc(24px + env(safe-area-inset-bottom, 0px)); }
    }
  `,
})
export class RecipeSheet implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly opener = document.activeElement as HTMLElement | null;

  readonly recipe = input.required<Recipe>();
  /** "Desayuno · opción 1 de 2". */
  readonly context = input('');
  readonly closed = output<void>();

  readonly facts = computed(() => {
    const r = this.recipe();
    const parts: string[] = [];
    if (r.prepMinutes) parts.push(minutes(r.prepMinutes));
    parts.push(r.servings === 1 ? '1 ración' : `${r.servings} raciones`);
    if (r.category) parts.push(r.category);
    return parts.join(' · ');
  });

  readonly amt = amount;

  ngAfterViewInit(): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('[role="dialog"]')?.focus());
  }

  ngOnDestroy(): void {
    if (this.opener?.isConnected) this.opener.focus();
  }

  /** Escape closes; Tab and Shift+Tab stay inside. */
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closed.emit();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...this.host.nativeElement.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')];
    if (!items.length) return;
    event.preventDefault();
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next = event.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
    items[next].focus();
  }
}
