import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ConfirmService } from '../../core/services/confirm.service';

/** Shows ConfirmService questions. Lives in the root component so every page can ask. */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    @if (confirm.current(); as q) {
      <div class="modal-backdrop confirm-backdrop" (click)="q.resolve(false)">
        <div class="modal confirm" role="alertdialog" aria-modal="true" aria-describedby="confirm-msg"
             (click)="$event.stopPropagation()" (keydown.escape)="q.resolve(false)">
          <p id="confirm-msg" class="msg">{{ q.message }}</p>
          <div class="modal-foot">
            <button #cancelBtn type="button" class="btn btn-outline" (click)="q.resolve(false)">{{ q.cancelText }}</button>
            <button #okBtn type="button" class="btn" [class.btn-danger]="q.danger" [class.btn-primary]="!q.danger"
                    (click)="q.resolve(true)">{{ q.confirmText }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .confirm-backdrop { z-index: 2100; }
    .confirm { max-width: 440px; }
    .msg { margin: 0; padding: 24px 24px 18px; line-height: 1.5; font-size: 1rem; overflow-wrap: anywhere; }
  `,
})
export class ConfirmDialog {
  readonly confirm = inject(ConfirmService);
  private readonly okBtn = viewChild<ElementRef<HTMLButtonElement>>('okBtn');
  private readonly cancelBtn = viewChild<ElementRef<HTMLButtonElement>>('cancelBtn');
  private returnFocus: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const q = this.confirm.current();
      if (q) {
        this.returnFocus ??= document.activeElement as HTMLElement | null;
        // Destructive questions start on «Cancelar», so a stray Enter doesn't delete anything.
        (q.danger ? this.cancelBtn() : this.okBtn())?.nativeElement.focus();
      } else if (this.returnFocus) {
        // Back to what had focus, unless the page already moved it somewhere else.
        const active = document.activeElement;
        if (this.returnFocus.isConnected && (!active || active === document.body)) this.returnFocus.focus?.();
        this.returnFocus = null;
      }
    });
  }
}
