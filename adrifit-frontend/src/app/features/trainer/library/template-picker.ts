import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { matchesSearch } from './library';

/** One template the picker offers. */
export interface PickerItem {
  id: number;
  name: string;
  /** "Intermedio · 8 semanas · 4 días". */
  meta: string;
  /** Also searched (the objective). */
  extra?: string | null;
}

/**
 * "Duplicar plantilla": choose the template to start from. The page makes the copy and opens it in the
 * editor. Dialog on desktop, bottom sheet on phones (global .modal styles); Escape and the backdrop close
 * it, Tab stays inside and the focus goes back to the button that opened it.
 */
@Component({
  selector: 'app-template-picker',
  imports: [MatIconModule],
  template: `
    <div class="modal-backdrop" (click)="cancel()">
      <div class="modal picker" role="dialog" aria-modal="true" aria-labelledby="picker-title" aria-describedby="picker-desc" tabindex="-1"
           (click)="$event.stopPropagation()" (keydown)="onKey($event)">
        <div class="modal-head">
          <h2 id="picker-title">{{ title() }}</h2>
          <button type="button" class="modal-close" aria-label="Cerrar" (click)="cancel()"><mat-icon>close</mat-icon></button>
        </div>
        <div class="modal-body">
          <p id="picker-desc" class="desc">{{ description() }}</p>
          <label class="search">
            <mat-icon aria-hidden="true">search</mat-icon>
            <span class="sr-only">{{ searchLabel() }}</span>
            <input #search type="search" [placeholder]="searchLabel() + '…'" [value]="query()" (input)="query.set(search.value)" autocomplete="off">
          </label>
          <div class="list" role="radiogroup" [attr.aria-label]="title()">
            @for (item of shown(); track item.id) {
              <label class="opt" [class.on]="selected() === item.id">
                <input type="radio" name="template" [value]="item.id" [checked]="selected() === item.id" (change)="selected.set(item.id)">
                <span class="opt-t"><b>{{ item.name }}</b>@if (item.meta) {<small>{{ item.meta }}</small>}</span>
                <mat-icon class="tick" aria-hidden="true">check_circle</mat-icon>
              </label>
            } @empty {
              <p class="none">{{ query() || !emptyText() ? 'Ninguna coincide con «' + query() + '».' : emptyText() }}</p>
            }
          </div>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-outline" (click)="cancel()">Cancelar</button>
          <button type="button" class="btn btn-primary" [disabled]="!selected() || busy()" (click)="confirm()">
            <mat-icon aria-hidden="true">{{ confirmIcon() }}</mat-icon>{{ busy() ? 'Duplicando…' : confirmLabel() }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .picker { max-width: 520px; outline: none; }
    .desc { margin: 0 0 12px; font-size: 0.875rem; color: var(--text-muted); line-height: 1.5; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .search { position: relative; display: block; }
    .search mat-icon {
      position: absolute; left: 12px; top: 50%; transform: translateY(-50%); font-size: 18px; width: 18px; height: 18px;
      color: var(--text-subtle); pointer-events: none;
    }
    .search input {
      width: 100%; min-height: 42px; padding: 0 12px 0 38px; border: 1px solid var(--border-strong); border-radius: 12px;
      background: var(--surface); color: var(--text); font: inherit; font-size: 0.875rem; outline: none;
    }
    .search input:focus { border-color: var(--brand); box-shadow: var(--ring); }
    .list { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; max-height: min(46vh, 360px); overflow-y: auto; padding: 2px; }
    .opt {
      display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 12px; border: 1px solid var(--border);
      border-radius: 12px; cursor: pointer; transition: border-color 0.2s, background 0.2s;
    }
    .opt:hover { border-color: var(--border-strong); background: var(--surface-2); }
    .opt.on { border-color: var(--brand); background: var(--brand-50); }
    .opt input { position: absolute; opacity: 0; width: 1px; height: 1px; }
    .opt:has(input:focus-visible) { box-shadow: var(--ring); }
    .opt-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .opt-t b { font-size: 0.9rem; font-weight: 600; overflow-wrap: anywhere; }
    .opt-t small { font-size: 0.78rem; color: var(--text-muted); }
    .tick { color: var(--brand); font-size: 20px; width: 20px; height: 20px; opacity: 0; }
    .opt.on .tick { opacity: 1; }
    .none { margin: 8px 0; font-size: 0.875rem; color: var(--text-muted); }
    @media (pointer: coarse) { .search input { min-height: 44px; } }
  `,
})
export class TemplatePicker implements AfterViewInit, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly opener = document.activeElement as HTMLElement | null;

  readonly items = input.required<PickerItem[]>();
  readonly title = input('Duplicar plantilla');
  readonly description = input('Elige de cuál partir: se crea una copia y se abre en el editor.');
  readonly searchLabel = input('Buscar');
  /** The confirm button (the diet editor also picks recipes with it). */
  readonly confirmLabel = input('Duplicar y editar');
  readonly confirmIcon = input('content_copy');
  /** Shown when there is nothing to pick. */
  readonly emptyText = input('');
  /** True while the page makes the copy. */
  readonly busy = input(false);
  readonly picked = output<number>();
  readonly closed = output<void>();

  readonly query = signal('');
  readonly selected = signal<number | null>(null);
  readonly shown = computed(() => this.items().filter((i) => matchesSearch(this.query(), i.name, i.extra)));

  ngAfterViewInit(): void {
    // On touch screens the keyboard would cover the list: the dialog gets the focus, not the search.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const target = touch ? '[role="dialog"]' : 'input[type="search"]';
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(target)?.focus());
  }

  ngOnDestroy(): void {
    // Back to the button that opened it (if it is still there).
    if (this.opener?.isConnected) this.opener.focus();
  }

  confirm(): void {
    const id = this.selected();
    if (id != null && !this.busy()) this.picked.emit(id);
  }

  cancel(): void {
    if (!this.busy()) this.closed.emit();
  }

  /** Escape closes; Tab and Shift+Tab stay inside the dialog. */
  onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.cancel();
      return;
    }
    if (event.key !== 'Tab') return;
    // First: the close button; last: the last enabled button of the footer.
    const focusable = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
