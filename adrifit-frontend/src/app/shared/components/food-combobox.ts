import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, computed, effect, inject, input, output, signal,
  untracked, viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { Observable, Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap, tap } from 'rxjs/operators';
import { FOOD_SEARCH_CACHE, FoodProduct, FoodService } from '../../core/services/food.service';

interface Query { q: string; supermarket: string | null; }

const CACHE = FOOD_SEARCH_CACHE;
const CACHE_SIZE = 150;
const MIN_CHARS = 2;
const LIMIT = 12;
let nextId = 0;
/** Mouse or trackpad (not a touch screen). */
const FINE_POINTER = () => typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

function cacheKey(q: Query): string {
  return `${q.supermarket ?? ''}\u0001${q.q.toLowerCase()}`;
}

/**
 * Text input for a food name with a type-ahead of the trainer's own foods (Biblioteca › Alimentos, listed
 * first and marked «Tuyo») and the food catalog (Open Food Facts data, searched in our backend). Writing is free: a name that isn't in the catalog is fine. Picking a product emits
 * `picked` (the form copies its values); editing the text by hand emits `typed`.
 *
 * Keyboard: ↓/↑ move through the results, Enter picks the highlighted one (the first, with a mouse; on
 * touch screens nothing until the arrows are used, so the keyboard's Intro keeps a name written by
 * hand), Esc closes, Tab picks the one reached with the arrows. Touch and mouse: tapping a result never
 * blurs the input. On phones the input is scrolled up
 * when the list opens so the keyboard doesn't cover it; the list never goes beyond the screen.
 * The list says where it searched ("En Mercadona · 12 resultados"). `compact`: the input looks like the
 * text of a table row until it is hovered or focused (diet editor).
 */
@Component({
  selector: 'app-food-combobox',
  imports: [ReactiveFormsModule, DecimalPipe, MatIconModule, CdkOverlayOrigin, CdkConnectedOverlay],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact]': 'compact()' },
  template: `
    <div class="fc" cdkOverlayOrigin #origin="cdkOverlayOrigin" [class.busy]="loading()">
      <input #field type="text" class="fc-input" [formControl]="control()" [placeholder]="placeholder()"
        [attr.id]="inputId()" [attr.aria-label]="ariaLabel()" role="combobox" aria-autocomplete="list" aria-haspopup="listbox"
        [attr.aria-expanded]="open()" [attr.aria-controls]="open() && results().length ? listId : null"
        [attr.aria-activedescendant]="open() && active() >= 0 ? optionId(active()) : null"
        autocomplete="off" autocapitalize="sentences" spellcheck="false" maxlength="200"
        (input)="onInput()" (keydown)="onKeydown($event)" (focus)="focused.set(true)" (blur)="onBlur()" />
      @if (loading()) { <span class="fc-spinner" aria-hidden="true"></span> }
      <span class="fc-sr" aria-live="polite">{{ announcement() }}</span>
    </div>

    <ng-template cdkConnectedOverlay [cdkConnectedOverlayOrigin]="origin" [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions" [cdkConnectedOverlayWidth]="panelWidth()"
      [cdkConnectedOverlayOffsetX]="offsetX()" [cdkConnectedOverlayViewportMargin]="8"
      (detach)="close()">
      <div class="fc-panel" [class.narrow]="panelWidth() < 430" [style.max-height.px]="panelMaxHeight()"
        (mousedown)="$event.preventDefault()">
        <div class="fc-head">
          <mat-icon class="fc-store" aria-hidden="true">storefront</mat-icon>
          <span>En <b>{{ supermarket() || 'todos los supermercados' }}</b> · {{ countText() }}</span>
        </div>
        @if (results().length) {
          <ul class="fc-list" role="listbox" [id]="listId" aria-label="Alimentos de la base de datos">
            @for (p of results(); track $index; let i = $index) {
              <li role="option" class="fc-opt" [id]="optionId(i)" [class.active]="i === active()"
                [attr.aria-selected]="i === active()" (click)="choose(p)" (mousemove)="hover(i)">
                <div class="fc-text">
                  <div class="fc-name">
                    <span>{{ p.name }}</span>
                    @if (p.custom) {
                      @if (p.replacesFoodId) {
                        <span class="fc-own" title="Tu corrección de un producto de Open Food Facts (Biblioteca › Alimentos)">Corregido</span>
                      } @else {
                        <span class="fc-own" title="Alimento tuyo, de Biblioteca › Alimentos">Tuyo</span>
                      }
                    }
                    @if (p.needsReview) {
                      <span class="fc-flag" title="Las kcal no cuadran con los macros: compruébalo en la etiqueta">Revisar</span>
                    }
                  </div>
                  @if (meta(p); as m) { <div class="fc-meta">{{ m }}</div> }
                </div>
                <div class="fc-macros">
                  <b>{{ p.kcal | number:'1.0-0' }} kcal</b>
                  <span>P {{ p.protein | number:'1.0-1' }} · HC {{ p.carbs | number:'1.0-1' }} · G {{ p.fat | number:'1.0-1' }}</span>
                  <small>por 100 g</small>
                </div>
              </li>
            }
          </ul>
        } @else {
          <p class="fc-empty" role="status">Sin resultados en la base de alimentos. Puedes escribirlo a mano y poner los macros,
            o añadirlo a tus alimentos en Biblioteca › Alimentos para tenerlo siempre.</p>
        }
        <div class="fc-foot">
          @if (keysHint() && panelWidth() >= 430) {
            <span class="fc-keys" aria-hidden="true"><kbd>↑</kbd> <kbd>↓</kbd> moverse · <kbd>Intro</kbd> elegir · <kbd>Esc</kbd> cerrar</span>
          }
          <span class="fc-data">Datos: <a href="https://es.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> ·
          <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL</a></span>
        </div>
      </div>
    </ng-template>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .fc { position: relative; }
    .fc-input {
      width: 100%; min-height: 40px; border: 1px solid var(--border-strong); border-radius: 10px; padding: 7px 10px;
      font: inherit; font-size: 0.88rem; background: var(--surface); color: var(--text); outline: none;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .fc.busy .fc-input { padding-right: 34px; }
    .fc-input::placeholder { color: var(--text-subtle); }
    .fc-input:focus { border-color: var(--brand); box-shadow: var(--ring); }
    :host(.invalid) .fc-input { border-color: var(--danger); }
    /* Compact (rows of the diet editor): the name reads as text until hovered or focused. */
    :host(.compact) .fc-input {
      min-height: 30px; padding: 4px 8px; border-color: transparent; background: transparent; font-weight: 600; font-size: 0.84375rem;
      text-overflow: ellipsis;
    }
    :host(.compact) .fc-input:hover { border-color: var(--border); background: var(--surface); }
    :host(.compact) .fc-input:placeholder-shown { border-color: var(--border); background: var(--surface); font-weight: 500; }
    :host(.compact) .fc-input:focus {
      border: 1.5px solid var(--brand); padding: 3.5px 7.5px; background: var(--surface); box-shadow: 0 0 0 3px var(--brand-50);
    }
    :host(.compact.invalid) .fc-input { border-color: var(--danger); background: var(--danger-bg); }
    :host(.compact) .fc.busy .fc-input { padding-right: 30px; }
    :host(.compact) .fc-spinner { right: 9px; width: 14px; height: 14px; margin-top: -7px; }
    @media (pointer: coarse) { :host(.compact) .fc-input { min-height: 44px; } }
    /* Phones: room above the input for the page header when it is scrolled up for the list. */
    @media (pointer: coarse) { .fc-input { scroll-margin-top: 140px; } }
    .fc-spinner {
      position: absolute; right: 11px; top: 50%; width: 16px; height: 16px; margin-top: -8px; border-radius: 50%;
      border: 2px solid var(--ink-150); border-top-color: var(--brand); animation: fc-spin 0.7s linear infinite;
    }
    @keyframes fc-spin { to { transform: rotate(360deg); } }
    .fc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

    .fc-panel {
      display: flex; flex-direction: column; max-height: 50vh; min-width: 0; overflow: hidden;
      background: var(--surface); border: 1px solid var(--border-strong); border-radius: 14px; box-shadow: var(--shadow-lg);
      margin-top: 4px; margin-bottom: 4px; font-size: 0.88rem; color: var(--text);
    }
    .fc-head {
      flex-shrink: 0; display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--ink-100);
      font-size: 0.72rem; color: var(--text-subtle); white-space: nowrap; overflow: hidden;
      span { overflow: hidden; text-overflow: ellipsis; }
      b { color: var(--text-muted); font-weight: 700; }
    }
    .fc-store { flex-shrink: 0; width: 15px; height: 15px; font-size: 15px; }
    .fc-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; margin: 0; padding: 4px; list-style: none; }
    .fc-opt {
      display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; align-items: center;
      padding: 9px 10px; border-radius: 10px; cursor: pointer;
    }
    .fc-opt + .fc-opt { margin-top: 2px; }
    .fc-opt.active { background: var(--brand-50); }
    .fc-text { min-width: 0; }
    .fc-name { display: flex; align-items: baseline; gap: 6px; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
    .fc-name > span:first-child { min-width: 0; }
    .fc-flag {
      flex-shrink: 0; padding: 1px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.02em;
      background: var(--warning-bg); color: var(--warning-fg); border: 1px solid var(--warning-border); cursor: help;
    }
    .fc-own {
      flex-shrink: 0; padding: 1px 7px; border-radius: 999px; font-size: 0.68rem; font-weight: 700; letter-spacing: 0.02em;
      background: var(--brand-50); color: var(--brand-fg); border: 1px solid var(--brand); cursor: help;
    }
    .fc-meta { margin-top: 2px; font-size: 0.76rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .fc-macros {
      display: flex; flex-direction: column; align-items: flex-end; text-align: right; white-space: nowrap;
      font-size: 0.76rem; color: var(--text-muted); line-height: 1.35;
      b { font-size: 0.84rem; color: var(--brand-fg); }
      small { font-size: 0.66rem; color: var(--text-subtle); }
    }
    /* Narrow list (phones): macros on their own line under the name. */
    .narrow .fc-opt { grid-template-columns: minmax(0, 1fr); }
    .narrow .fc-macros { flex-direction: row; flex-wrap: wrap; align-items: baseline; gap: 0 6px; text-align: left; white-space: normal; }
    .fc-empty { margin: 0; padding: 14px 14px 10px; color: var(--text-muted); font-size: 0.84rem; line-height: 1.5; }
    .fc-foot {
      flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap;
      padding: 7px 12px; border-top: 1px solid var(--ink-100); background: var(--surface-2);
      font-size: 0.7rem; color: var(--text-subtle);
      kbd {
        display: inline-block; padding: 0 5px; border: 1px solid var(--border); border-radius: 5px; background: var(--surface);
        font: inherit; font-size: 0.66rem; line-height: 1.5; color: var(--text-muted);
      }
      .fc-data { margin-left: auto; }
      a { color: var(--text-muted); text-decoration: underline; text-underline-offset: 2px; }
      a:hover { color: var(--brand-fg); }
    }
  `,
})
export class FoodCombobox {
  private readonly foods = inject(FoodService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  /** The form control with the food name. */
  readonly control = input.required<FormControl<string | null>>();
  /** Only products seen in this chain (null = every supermarket). */
  readonly supermarket = input<string | null>(null);
  readonly placeholder = input('Escribe para buscar…');
  readonly ariaLabel = input('Alimento');
  /** id of the input, for a <label for>. */
  readonly inputId = input<string | null>(null);
  /** Looks like plain text until hovered or focused (rows of a table). */
  readonly compact = input(false);
  readonly picked = output<FoodProduct>();
  /** The user changed the text by hand (what was picked no longer applies). */
  readonly typed = output<string>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
  private readonly overlay = viewChild(CdkConnectedOverlay);

  readonly listId = `fc-list-${nextId++}`;
  /** Under the input, or above it when there is no room below (offsetX keeps it on screen). */
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ];

  readonly focused = signal(false);
  readonly loading = signal(false);
  readonly results = signal<FoodProduct[]>([]);
  readonly active = signal(-1);
  readonly panelWidth = signal(340);
  readonly panelMaxHeight = signal(360);
  readonly offsetX = signal(0);
  /** Text the current results belong to (null = nothing searched yet, the list stays closed). */
  private readonly answered = signal<string | null>(null);
  private readonly dismissed = signal(false);
  /** The highlighted result was reached with the arrows (then Tab picks it). */
  private keyboardMoved = false;
  private blurTimer?: ReturnType<typeof setTimeout>;
  private readonly queries = new Subject<Query>();

  readonly open = computed(() => this.focused() && !this.dismissed() && this.answered() !== null);
  /** "12 resultados", "1 resultado", "sin resultados" (head of the list). */
  readonly countText = computed(() => {
    const n = this.results().length;
    return n === 0 ? 'sin resultados' : n === 1 ? '1 resultado' : `${n} resultados`;
  });
  /** ↑ ↓ Intro Esc under the list: only with a keyboard and a mouse. */
  readonly keysHint = signal(FINE_POINTER());
  readonly announcement = computed(() => {
    if (!this.open()) return '';
    const n = this.results().length;
    return n ? `${n} ${n === 1 ? 'alimento encontrado' : 'alimentos encontrados'}` : 'Sin resultados en la base de alimentos';
  });

  constructor() {
    this.queries.pipe(
      debounceTime(200),
      distinctUntilChanged((a, b) => cacheKey(a) === cacheKey(b)),
      switchMap((q) => this.fetch(q).pipe(map((foods) => ({ q, foods })))),
      takeUntilDestroyed(),
    ).subscribe(({ q, foods }) => {
      this.loading.set(false);
      if (q.q !== this.text()) return;
      this.results.set(foods);
      // With a mouse/keyboard Enter takes the first result; on touch screens the keyboard's Intro only
      // closes the list, so a name written by hand is never swapped for a product.
      this.active.set(foods.length && FINE_POINTER() ? 0 : -1);
      this.keyboardMoved = false;
      // Answer for an input the user already left (a tap on another row): keep it, don't open it.
      if (document.activeElement !== this.field().nativeElement) this.dismissed.set(true);
      this.answered.set(q.q);
    });

    // Every time the list opens (results, typing again, ↓): size and place it for where the input is now.
    let wasOpen = false;
    effect(() => {
      const open = this.open();
      if (open && !wasOpen) untracked(() => this.opened());
      wasOpen = open;
    });

    // Another supermarket chosen: earlier results no longer apply; search again if the user is in this input.
    effect(() => {
      const supermarket = this.supermarket();
      untracked(() => {
        this.answered.set(null);
        this.results.set([]);
        if (this.focused() && this.text().length >= MIN_CHARS) this.queries.next({ q: this.text(), supermarket });
      });
    });

    // Keep the list next to the input while the page (or the phone keyboard) moves.
    this.zone.runOutsideAngular(() => {
      let frame = 0;
      const follow = () => {
        if (!this.open() || frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.measure();
          this.overlay()?.overlayRef?.updatePosition();
        });
      };
      document.addEventListener('scroll', follow, { capture: true, passive: true });
      window.addEventListener('resize', follow, { passive: true });
      window.visualViewport?.addEventListener('resize', follow, { passive: true });
      window.visualViewport?.addEventListener('scroll', follow, { passive: true });
      this.destroyRef.onDestroy(() => {
        cancelAnimationFrame(frame);
        document.removeEventListener('scroll', follow, { capture: true });
        window.removeEventListener('resize', follow);
        window.visualViewport?.removeEventListener('resize', follow);
        window.visualViewport?.removeEventListener('scroll', follow);
        clearTimeout(this.blurTimer);
      });
    });
  }

  optionId(i: number): string {
    return `${this.listId}-opt-${i}`;
  }

  /**
   * "Hacendado · Visto en Mercadona · 500 g" (the trainer's own foods: "Gadis · En Gadis · 1 ud = 150 g"; fruit,
   * eggs… of the catalog: "1 ud ≈ 120 g", the usual weight).
   */
  meta(p: FoodProduct): string {
    const where = p.supermarket ? (p.custom ? `En ${p.supermarket}` : `Visto en ${p.supermarket}`) : null;
    const unit = p.unitGrams ? `1 ud ${p.custom ? '=' : '≈'} ${+p.unitGrams} g` : null;
    return [p.brand, where, p.quantity, unit].filter((x) => !!x).join(' · ');
  }

  onInput(): void {
    const q = this.text();
    this.typed.emit(this.control().value ?? '');
    this.dismissed.set(false);
    if (q.length < MIN_CHARS) {
      this.answered.set(null);
      this.results.set([]);
      this.loading.set(false);
      this.queries.next({ q: '', supermarket: this.supermarket() });
      return;
    }
    this.queries.next({ q, supermarket: this.supermarket() });
  }

  onKeydown(event: KeyboardEvent): void {
    const n = this.results().length;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!this.open()) {
          // Reopen what was there, or search what is written.
          if (this.answered() === this.text() && this.text().length >= MIN_CHARS) {
            this.dismissed.set(false);
          } else if (this.text().length >= MIN_CHARS) {
            this.dismissed.set(false);
            this.queries.next({ q: this.text(), supermarket: this.supermarket() });
          }
          event.preventDefault();
          return;
        }
        if (!n) return;
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.active.update((i) => (i < 0 ? (step > 0 ? 0 : n - 1) : (i + step + n) % n));
        this.keyboardMoved = true;
        this.scrollToActive();
        return;
      }
      case 'Enter':
        if (this.open()) {
          event.preventDefault();
          const p = this.results()[this.active()];
          if (p) this.choose(p);
          else this.close();
        }
        return;
      case 'Escape':
        if (this.open()) {
          event.preventDefault();
          event.stopPropagation();
          this.close();
        }
        return;
      case 'Tab':
        if (this.open()) {
          const p = this.keyboardMoved ? this.results()[this.active()] : undefined;
          if (p) this.choose(p);
          else this.close();
        }
        return;
    }
  }

  onBlur(): void {
    // A short delay: a tap on a result, or on the attribution links, lands first.
    clearTimeout(this.blurTimer);
    this.blurTimer = setTimeout(() => {
      if (document.activeElement !== this.field().nativeElement) this.focused.set(false);
    }, 150);
  }

  hover(i: number): void {
    if (this.active() !== i) {
      this.active.set(i);
      this.keyboardMoved = false;
    }
  }

  choose(p: FoodProduct): void {
    this.picked.emit(p);
    // What is written now is the product name: its results are the ones shown. The empty query resets
    // distinctUntilChanged, so writing the previous text again searches again.
    this.answered.set(this.text());
    this.queries.next({ q: '', supermarket: null });
    this.close();
  }

  close(): void {
    this.dismissed.set(true);
    this.active.set(-1);
  }

  private text(): string {
    return (this.control().value ?? '').trim();
  }

  private fetch(q: Query): Observable<FoodProduct[]> {
    if (q.q.length < MIN_CHARS) return of([]);
    const key = cacheKey(q);
    const cached = CACHE.get(key);
    if (cached) return of(cached);
    this.loading.set(true);
    return this.foods.search(q.q, q.supermarket, LIMIT).pipe(
      tap((foods) => {
        CACHE.set(key, foods);
        if (CACHE.size > CACHE_SIZE) CACHE.delete(CACHE.keys().next().value!);
      }),
      // Search down for a moment: the field keeps working as plain text.
      catchError(() => of([] as FoodProduct[])),
    );
  }

  /** The list just appeared: size it and, on phones, bring the input up so the keyboard doesn't hide it. */
  private opened(): void {
    this.measure();
    if (!matchMedia('(pointer: coarse)').matches) return;
    const el = this.field().nativeElement;
    const vv = window.visualViewport;
    const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const rect = el.getBoundingClientRect();
    if (visibleBottom - rect.bottom < Math.min(320, (vv?.height ?? window.innerHeight) * 0.45)) {
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  }

  /**
   * Width (at least 320 px, never wider than the screen), position (under the input, moved left only as
   * much as needed to keep 8 px from the screen edges) and the height that fits in the visible area.
   */
  private measure(): void {
    const el = this.field().nativeElement;
    const rect = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vv = window.visualViewport;
    const visibleTop = vv ? vv.offsetTop : 0;
    const visibleHeight = vv ? vv.height : window.innerHeight;
    const below = visibleTop + visibleHeight - rect.bottom - 16;
    const above = rect.top - visibleTop - 16;
    const room = below >= 220 || below >= above ? below : above;
    // Wide enough for the name and the macros of each product (470 px in the mockup).
    const width = Math.round(Math.min(Math.max(rect.width, FINE_POINTER() ? 470 : 320), vw - 16));
    const left = Math.max(8, Math.min(rect.left, vw - 8 - width));
    this.panelWidth.set(width);
    this.offsetX.set(Math.round(left - rect.left));
    this.panelMaxHeight.set(Math.round(Math.max(160, Math.min(room, window.innerHeight * 0.5))));
  }

  private scrollToActive(): void {
    const i = this.active();
    // After the view updates the active class.
    requestAnimationFrame(() => document.getElementById(this.optionId(i))?.scrollIntoView({ block: 'nearest' }));
  }
}
