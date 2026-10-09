import { Component, computed, input } from '@angular/core';
import { MuscleSets } from '../../../shared/utils/blocks';

/** Weekly effective series: 10 to 20 is the usual range; under 10 is low and under 8 too low. */
export type VolumeTone = 'ok' | 'low' | 'bad';

export function volumeTone(sets: number): VolumeTone {
  return sets < 8 ? 'bad' : sets < 10 ? 'low' : 'ok';
}

/** "Bíceps", "Bíceps y Tríceps", "Bíceps, Tríceps y Gemelo". */
export function listNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}`;
}

const TONE_TEXT: Record<VolumeTone, string> = { ok: '', low: 'por debajo de 10', bad: 'por debajo de 8' };

/** "Series por músculo (semana)" of the routine editor: one bar per muscle group, out of 20 series. */
@Component({
  selector: 'app-muscle-volume',
  template: `
    <div class="mv-h">
      <h3 id="mv-title">Series por músculo</h3>
      <span class="mv-sub">semana · efectivas</span>
    </div>
    @if (rows().length) {
      <ul class="mv-list" aria-labelledby="mv-title">
        @for (r of view(); track r.muscle) {
          <li class="mb" [class.low]="r.tone === 'low'" [class.bad]="r.tone === 'bad'">
            <span class="mb-n" [title]="r.muscle">{{ r.muscle }}</span>
            <span class="mb-bar" aria-hidden="true"><b [style.width.%]="r.pct"></b></span>
            <b class="mb-v">{{ r.sets }}</b>
            @if (r.toneText) { <span class="sr-only">, {{ r.toneText }}</span> }
          </li>
        }
      </ul>
      @if (tooLow().length) {
        <p class="mv-warn">{{ tooLow() }} por debajo de 8 series semanales.</p>
      }
      @if (ungrouped() > 0) {
        <p class="mv-note">{{ ungrouped() }} {{ ungrouped() === 1 ? 'serie' : 'series' }} sin grupo muscular.</p>
      }
    } @else {
      <p class="mv-note">
        @if (ungrouped() > 0) { {{ ungrouped() }} {{ ungrouped() === 1 ? 'serie' : 'series' }} sin grupo muscular. }
        Indica el grupo muscular de cada ejercicio para ver aquí las series de la semana.
      </p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .mv-h { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
    h3 { font-size: 0.9375rem; font-weight: 700; letter-spacing: -0.02em; }
    .mv-sub { font-size: 0.75rem; color: var(--text-subtle); white-space: nowrap; }
    .mv-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .mb {
      --tone: var(--brand);
      display: grid; grid-template-columns: 84px minmax(0, 1fr) 24px; gap: 8px; align-items: center; font-size: 0.78125rem;
      &.low { --tone: var(--warning); }
      &.bad { --tone: var(--danger); }
    }
    .mb-n { color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .mb-bar { display: block; height: 8px; border-radius: 6px; background: var(--ink-100); overflow: hidden; }
    .mb-bar b { display: block; height: 100%; border-radius: 6px; background: var(--tone); transition: width 0.3s var(--ease); }
    .mb-v { text-align: right; font-weight: 700; color: var(--text); }
    .mv-warn, .mv-note { margin: 0; font-size: 0.71875rem; line-height: 1.45; color: var(--text-subtle); }
  `,
})
export class MuscleVolume {
  readonly rows = input<MuscleSets[]>([]);
  readonly ungrouped = input(0);

  readonly view = computed(() =>
    this.rows().map((r) => {
      const tone = volumeTone(r.sets);
      return { ...r, tone, toneText: TONE_TEXT[tone], pct: Math.min(100, (r.sets / 20) * 100) };
    }),
  );
  readonly tooLow = computed(() => listNames(this.rows().filter((r) => volumeTone(r.sets) === 'bad').map((r) => r.muscle)));
}
