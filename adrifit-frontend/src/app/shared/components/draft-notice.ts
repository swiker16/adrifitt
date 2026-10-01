import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { draftAge } from '../utils/drafts';

/** "We recovered your unsaved changes" notice with a Discard button (forms with drafts). */
@Component({
  selector: 'app-draft-notice',
  imports: [MatIconModule],
  template: `
    @if (savedAt(); as at) {
      <div class="alert info draft-notice" role="status">
        <mat-icon>restore</mat-icon>
        <span>Hemos recuperado lo que tenías sin guardar ({{ age(at) }}). {{ hint() }}</span>
        <button type="button" class="btn btn-outline btn-sm" (click)="discard.emit()">Descartar</button>
      </div>
    }
  `,
  styles: `
    .draft-notice { align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
    .draft-notice span { flex: 1; min-width: 200px; }
  `,
})
export class DraftNotice {
  readonly savedAt = input<number | null>(null);
  readonly hint = input('Revísalo y guarda para no perderlo.');
  readonly discard = output<void>();

  age(at: number): string {
    return draftAge(at);
  }
}
