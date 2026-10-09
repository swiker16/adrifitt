import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PhotoSlot } from './report-utils';

/**
 * Body outline that shows how to stand for each photo: from the front (Frontal, Espalda and Libre) or
 * from the side (Perfil derecho; Perfil izquierdo looks the other way). Drawn with currentColor, so the parent sets its colour,
 * fill or dashed stroke.
 */
@Component({
  selector: 'app-pose-figure',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 60 100" aria-hidden="true" focusable="false" [class.flip]="slot() === 'SIDE_LEFT'">
      @if (side()) {
        <circle cx="31" cy="12" r="7.5" />
        <path d="M25 25Q32 22 37 26L39 44L36 58L37 98L30 98L29 64L27 98L22 98L24 58L23 40Z" />
      } @else {
        <circle cx="30" cy="12" r="8" />
        <path d="M18 26Q30 21 42 26L47 55L41 56L38 37L38 60L40 98L33 98L30 64L27 98L20 98L22 60L22 37L19 56L13 55Z" />
      }
    </svg>
  `,
  styles: `
    :host { display: block; line-height: 0; }
    svg { display: block; width: 100%; height: auto; overflow: visible; }
    svg.flip { transform: scaleX(-1); }
  `,
})
export class PoseFigure {
  readonly slot = input<PhotoSlot>('FRONT');
  readonly side = computed(() => this.slot() === 'SIDE_RIGHT' || this.slot() === 'SIDE_LEFT' || this.slot() === 'EXTRA');
}
