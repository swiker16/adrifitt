import { Component, computed, input } from '@angular/core';

/**
 * Small weight line of the check-in review (mockup 06: "Peso · 12 semanas ─── −1,6 kg"): the weights of
 * every check-in, a dashed line at the target weight and a ring on the last one. It stretches to the
 * width it gets; the ring is drawn in HTML so it stays round.
 */
@Component({
  selector: 'app-weight-spark',
  template: `
    @if (shape(); as sh) {
      <svg [attr.viewBox]="'0 0 ' + W + ' ' + H" preserveAspectRatio="none" aria-hidden="true">
        @if (sh.targetY !== null) {
          <line x1="0" [attr.x2]="W" [attr.y1]="sh.targetY" [attr.y2]="sh.targetY" class="target" />
        }
        <path [attr.d]="sh.path" class="line" />
      </svg>
      <span class="end" [style.left.%]="sh.endX" [style.top.%]="sh.endY" aria-hidden="true"></span>
    }
  `,
  styles: `
    :host { display: block; position: relative; height: 44px; min-width: 0; }
    svg { display: block; width: 100%; height: 100%; overflow: visible; }
    .line { fill: none; stroke: var(--brand); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
    .target { stroke: var(--success); stroke-width: 1.5; stroke-dasharray: 3 4; vector-effect: non-scaling-stroke; }
    .end {
      position: absolute; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%;
      background: var(--surface); border: 2.5px solid var(--brand); box-sizing: border-box;
    }
  `,
})
export class WeightSpark {
  /** Weights, oldest first. */
  readonly values = input<number[]>([]);
  readonly target = input<number | null>(null);

  readonly W = 420;
  readonly H = 44;
  private readonly PAD = 5;

  readonly shape = computed(() => {
    const v = this.values().filter((x) => Number.isFinite(x));
    if (v.length < 2) return null;
    const t = this.target();
    const all = t !== null ? [...v, t] : v;
    let min = Math.min(...all);
    let max = Math.max(...all);
    if (max - min < 1) { min -= 0.5; max += 0.5; }
    const h = this.H - 2 * this.PAD;
    const y = (n: number) => this.PAD + ((max - n) / (max - min)) * h;
    const x = (i: number) => (i / (v.length - 1)) * this.W;
    const path = v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join(' ');
    const last = v[v.length - 1];
    return {
      path,
      targetY: t !== null ? y(t) : null,
      endX: 100,
      endY: (y(last) / this.H) * 100,
    };
  });
}
