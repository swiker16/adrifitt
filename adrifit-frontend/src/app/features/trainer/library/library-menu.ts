import { Component, ElementRef, HostListener, inject, input, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

/** One action of a card's "⋯" menu. */
export interface MenuAction {
  key: string;
  label: string;
  icon: string;
  danger?: boolean;
  disabled?: boolean;
  /** Why it is disabled (title and screen readers). */
  hint?: string;
}

/**
 * The "⋯" menu of a library card. Arrow keys, Home and End move between the actions, Escape closes it
 * and gives the focus back to the button; a click outside closes it.
 */
@Component({
  selector: 'app-library-menu',
  imports: [MatIconModule],
  template: `
    <button #trigger type="button" class="trigger" aria-haspopup="menu" [attr.aria-expanded]="open()"
            [attr.aria-label]="label()" [title]="label()" (click)="toggle()">
      <mat-icon aria-hidden="true">more_horiz</mat-icon>
    </button>
    @if (open()) {
      <div class="menu" role="menu" [attr.aria-label]="label()" (keydown)="onKey($event)">
        @for (a of actions(); track a.key) {
          <button type="button" role="menuitem" [class.danger]="a.danger" [disabled]="a.disabled"
                  [attr.title]="a.disabled && a.hint ? a.hint : null" (click)="choose(a)">
            <mat-icon aria-hidden="true">{{ a.icon }}</mat-icon>
            <span>{{ a.label }}@if (a.disabled && a.hint) {<small>{{ a.hint }}</small>}</span>
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host { position: relative; display: block; flex: none; z-index: 2; }
    .trigger {
      width: 36px; height: 36px; margin: -6px -8px 0 0; border: 0; border-radius: 10px; background: transparent;
      color: var(--text-subtle); display: grid; place-items: center; cursor: pointer; transition: background 0.2s, color 0.2s;
    }
    .trigger:hover, .trigger[aria-expanded='true'] { background: var(--ink-100); color: var(--text); }
    .menu {
      position: absolute; right: -8px; top: calc(100% + 2px); z-index: 30; min-width: 196px;
      display: flex; flex-direction: column; padding: 6px; border-radius: 14px;
      background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-lg);
      animation: rise 0.16s var(--ease) both;
    }
    .menu button {
      display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 8px 12px; border: 0; border-radius: 10px;
      background: transparent; color: var(--text); font: inherit; font-size: 0.875rem; font-weight: 500; text-align: left; cursor: pointer;
    }
    .menu button span { display: flex; flex-direction: column; min-width: 0; }
    .menu button:has(small) { align-items: flex-start; }
    .menu button:has(small) mat-icon { margin-top: 1px; }
    .menu button small { font-size: 0.72rem; font-weight: 500; color: var(--text-subtle); white-space: normal; max-width: 200px; }
    .menu mat-icon { font-size: 19px; width: 19px; height: 19px; color: var(--text-muted); }
    .menu button:hover:not(:disabled), .menu button:focus-visible { background: var(--surface-2); }
    :host-context(html[data-theme='dark']) .menu button:hover:not(:disabled),
    :host-context(html[data-theme='dark']) .menu button:focus-visible { background: var(--ink-100); }
    .menu button.danger, .menu button.danger mat-icon { color: var(--danger); }
    .menu button:disabled { cursor: not-allowed; color: var(--text-subtle); }
    .menu button:disabled mat-icon { opacity: 0.5; }
    @media (pointer: coarse) {
      .trigger { width: 44px; height: 44px; margin: -10px -12px 0 0; }
      .menu button { min-height: 44px; }
    }
  `,
})
export class LibraryMenu {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Accessible name of the button and the menu: "Acciones de «Fuerza 5×5»". */
  readonly label = input.required<string>();
  readonly actions = input.required<MenuAction[]>();
  readonly picked = output<string>();
  /** Open or closed (the card goes above its neighbours while open). */
  readonly openChange = output<boolean>();

  readonly open = signal(false);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  toggle(): void {
    if (this.open()) {
      this.close();
      return;
    }
    this.open.set(true);
    this.openChange.emit(true);
    setTimeout(() => this.items()[0]?.focus());
  }

  close(focusBack = false): void {
    if (!this.open()) return;
    this.open.set(false);
    this.openChange.emit(false);
    if (focusBack) this.trigger().nativeElement.focus();
  }

  choose(action: MenuAction): void {
    if (action.disabled) return;
    this.close(true);
    this.picked.emit(action.key);
  }

  onKey(event: KeyboardEvent): void {
    const items = this.items();
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown': next = (at + 1) % items.length; break;
      case 'ArrowUp': next = (at - 1 + items.length) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      case 'Escape': event.preventDefault(); event.stopPropagation(); this.close(true); return;
      case 'Tab': this.close(); return;
      default: return;
    }
    event.preventDefault();
    items[next].focus();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close(true);
  }

  private items(): HTMLElement[] {
    return Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
  }
}
