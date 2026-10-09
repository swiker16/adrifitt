import { Component, LOCALE_ID, computed, inject, input, signal } from '@angular/core';
import { formatNumber } from '@angular/common';

export interface BarPoint {
  label: string;
  value: number;
  /** Second bar next to this one (e.g. cancellations next to new clients), in `color2`. */
  value2?: number;
  /** Stacked on top of `value` with a hatched fill (e.g. what is still pending this month). */
  extra?: number;
  /** Label for narrow charts (default: `label`). */
  short?: string;
  /** Tooltip lines (default "label: value unit"); the first one is the title, `**…**` is bold. */
  tip?: string[];
}

interface Bar {
  i: number;
  label: string;
  short: string;
  /** Heights in % of the plot. */
  v: number;
  v2: number | null;
  x: number;
  stub: boolean;
  tip: { text: string; bold: boolean }[][];
  aria: string;
}

/**
 * Responsive vertical bar chart in plain HTML/CSS (no libraries). Optional: a y axis with gridlines,
 * a reference line (e.g. the MRR), a highlighted bar with a hatched part on top, pairs of bars and a
 * tooltip that follows the pointer, a tap or the arrow keys.
 */
@Component({
  selector: 'app-bar-chart',
  template: `
    @if (!hasData()) {
      <div class="chart-empty">{{ emptyText() }}</div>
    } @else {
      <div class="bc" [style.--gut.px]="gutter()" [style.--h.px]="height()" [style.--bw.%]="barWidth()">
        <div class="plot" role="list" tabindex="0" [attr.aria-label]="label()"
             (keydown)="onKey($event)" (focus)="onFocus()" (blur)="hover.set(null)" (pointerleave)="onLeave($event)">
          @for (t of ticks(); track t.value) {
            <div class="gl" [style.bottom.%]="t.pct" aria-hidden="true"><span>{{ t.label }}</span></div>
          }
          @if (refLine(); as r) {
            <div class="ref" [style.bottom.%]="r" aria-hidden="true">@if (refLabel()) {<span>{{ refLabel() }}</span>}</div>
          }
          @for (b of bars(); track b.i) {
            <div class="col" role="listitem" [class.on]="active() === b.i" [attr.aria-label]="b.aria"
                 (pointerenter)="hover.set(b.i)" (click)="hover.set(b.i)">
              @if (b.v2 === null) {
                @if (b.x > 0) {
                  <i class="x" [style.height.%]="b.x"></i>
                }
                <i class="v" [class.stub]="b.stub" [class.flat]="b.x > 0" [style.height.%]="b.stub ? null : b.v"
                   [style.background]="b.stub ? null : b.i === highlight() ? highlightColor() : color()"></i>
              } @else {
                <span class="pair">
                  <i class="v" [class.stub]="b.stub" [style.height.%]="b.stub ? null : b.v" [style.background]="b.stub ? null : color()"></i>
                  <i class="v" [style.height.%]="b.v2" [style.background]="color2()"></i>
                </span>
              }
              @if (active() === b.i) {
                <div class="tip" [class.r]="b.i < bars().length / 2" [class.pin]="hover() === null" [style.top]="tipTop()" aria-hidden="true">
                  @for (line of b.tip; track $index) {
                    <div [class.t2]="$index > 0">
                      @for (part of line; track $index) {
                        @if (part.bold) {<b>{{ part.text }}</b>} @else {{{ part.text }}}
                      }
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>
        <div class="xl" aria-hidden="true">
          @for (b of bars(); track b.i) {
            <span [class.hl]="b.i === highlight()"><span class="long">{{ b.label }}</span><span class="short">{{ b.short }}</span></span>
          }
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; width: 100%; }
    .bc { container-type: inline-size; }
    .plot {
      position: relative; height: var(--h); margin-left: var(--gut); display: flex; align-items: stretch;
      border-bottom: 1px solid var(--border); outline: none; touch-action: pan-y;
    }
    .plot:focus-visible { box-shadow: var(--ring); border-radius: 6px; }
    .gl { position: absolute; left: 0; right: 0; border-top: 1px dashed var(--ink-150); pointer-events: none; }
    .gl span {
      position: absolute; right: calc(100% + 6px); top: -8px; font-size: 10.5px; line-height: 16px;
      color: var(--text-subtle); white-space: nowrap; font-variant-numeric: tabular-nums;
    }
    .ref { position: absolute; left: 0; right: 0; z-index: 5; border-top: 2px dotted var(--text); pointer-events: none; }
    .ref span {
      position: absolute; right: 0; bottom: 4px; font-size: 11px; font-weight: 700; line-height: 16px; white-space: nowrap;
      background: var(--text); color: var(--surface); border-radius: 6px; padding: 1px 6px;
    }
    .col {
      position: relative; flex: 1 1 0; min-width: 0; height: 100%;
      display: flex; flex-direction: column; justify-content: flex-end; align-items: center; cursor: default;
    }
    .col.on { z-index: 4; }
    .col > i { display: block; width: var(--bw); border-radius: 5px 5px 0 0; transition: filter .15s; }
    .col.on > i.v:not(.stub), .col.on .pair i:not(.stub) { filter: brightness(.94) saturate(1.1); }
    .col > i.flat { border-radius: 0; }
    .col > i.x {
      background: repeating-linear-gradient(45deg, var(--brand-100) 0 4px, var(--surface) 4px 8px);
      border: 1px dashed var(--brand-400); border-bottom: 0;
    }
    i.stub { height: 2px; background: var(--ink-150); border-radius: 1px; }
    .pair { display: flex; align-items: flex-end; justify-content: center; gap: 2px; width: var(--bw); height: 100%; }
    .pair i { display: block; flex: 0 1 8px; min-width: 2px; border-radius: 3px 3px 0 0; }
    .tip {
      position: absolute; z-index: 1; top: 4px; right: calc(50% + var(--bw) / 2 + 6px);
      background: var(--inverse); color: var(--on-dark-1); font-size: 11.5px; line-height: 1.35; white-space: nowrap;
      border-radius: 10px; padding: 7px 9px; box-shadow: 0 8px 20px -6px rgba(0, 0, 0, .4); pointer-events: none;
    }
    .tip.r { right: auto; left: calc(50% + var(--bw) / 2 + 6px); }
    .tip b { font-weight: 700; }
    .tip .t2 { color: var(--on-dark-3); }
    .xl { display: flex; margin: 6px 0 0 var(--gut); font-size: 11px; line-height: 16px; color: var(--text-subtle); }
    .xl > span { flex: 1 1 0; min-width: 0; text-align: center; white-space: nowrap; overflow: hidden; }
    .xl > span.hl { color: var(--brand-fg); font-weight: 700; }
    .xl .short { display: none; }
    @container (max-width: 420px) {
      .xl .long { display: none; }
      .xl .short { display: inline; }
      /* On a phone the pinned tooltip would cover most bars: it only shows after a tap or with the keyboard. */
      .tip.pin { display: none; }
    }
    .chart-empty { color: var(--text-subtle); font-size: 0.88rem; padding: 36px 0; text-align: center; }
  `,
})
export class BarChart {
  private readonly locale = inject(LOCALE_ID);

  readonly points = input<BarPoint[]>([]);
  readonly unit = input('');
  readonly color = input('var(--brand)');
  readonly color2 = input('var(--danger)');
  readonly emptyText = input('Sin datos todavía.');
  /** Accessible name of the chart. */
  readonly label = input('Gráfico de barras');
  /** Plot height in px (the labels go below). */
  readonly height = input(168);
  /** Width of each bar (or pair) in % of its slot. */
  readonly barWidth = input(60);
  /** Y axis with dashed gridlines; `tickUnit` goes after its numbers ("700 €"). */
  readonly axis = input(false);
  readonly tickUnit = input('');
  /** Whole-number ticks (counts). */
  readonly integer = input(false);
  /** Reference line (e.g. the current MRR) and the label on its right end. */
  readonly refValue = input<number | null>(null);
  readonly refLabel = input('');
  /** Index of the highlighted bar (-1: none): its own fill and a bold label. */
  readonly highlight = input(-1);
  readonly highlightColor = input('var(--brand-gradient)');
  /** Shows the tooltip of the highlighted bar while no other bar is pointed at (not on narrow charts). */
  readonly pinTip = input(false);

  readonly hover = signal<number | null>(null);
  readonly active = computed(() => {
    const h = this.hover();
    if (h !== null && h < this.points().length) return h;
    return this.pinTip() && this.highlight() >= 0 ? this.highlight() : null;
  });

  readonly hasData = computed(() => this.points().some((p) => p.value > 0 || (p.value2 ?? 0) > 0 || (p.extra ?? 0) > 0));

  private readonly maxValue = computed(() =>
    Math.max(0, this.refValue() ?? 0, ...this.points().map((p) => Math.max(p.value + (p.extra ?? 0), p.value2 ?? 0))),
  );

  /** Top of the scale: some room above the tallest bar when there is an axis. */
  private readonly top = computed(() => (this.axis() ? this.maxValue() * 1.08 : this.maxValue()) || 1);

  readonly ticks = computed(() => {
    if (!this.axis()) return [];
    const top = this.top();
    const step = niceStep(this.maxValue() / 3, this.integer());
    const ref = this.refValue();
    const out: { value: number; pct: number; label: string }[] = [];
    for (let t = 0; t <= top * 0.95; t += step) {
      // A gridline right on the reference line only adds noise.
      if (t > 0 && ref !== null && Math.abs(t - ref) < top * 0.1) continue;
      out.push({ value: t, pct: (t / top) * 100, label: t === 0 ? '0' : this.num(t) + (this.tickUnit() ? ' ' + this.tickUnit() : '') });
    }
    return out;
  });

  readonly gutter = computed(() => {
    const longest = Math.max(0, ...this.ticks().map((t) => t.label.length));
    return this.axis() ? Math.max(24, 10 + longest * 6) : 0;
  });

  readonly refLine = computed(() => {
    const r = this.refValue();
    return r !== null && r > 0 ? (r / this.top()) * 100 : null;
  });

  /** The tooltip goes under a reference line that runs along the top (its label sits above it). */
  readonly tipTop = computed(() => {
    const r = this.refLine();
    return r !== null && r >= 50 ? `calc(${100 - r}% + 8px)` : '4px';
  });

  readonly bars = computed<Bar[]>(() => {
    const top = this.top();
    const unit = this.unit() ? ' ' + this.unit() : '';
    return this.points().map((p, i) => {
      const tip = p.tip ?? [
        `${p.label}: ${this.num(p.value)}${unit}` + (p.value2 !== undefined ? ` · ${this.num(p.value2)}` : ''),
      ];
      return {
        i,
        label: p.label,
        short: p.short ?? p.label,
        v: (p.value / top) * 100,
        v2: p.value2 === undefined ? null : (p.value2 / top) * 100,
        x: ((p.extra ?? 0) / top) * 100,
        stub: p.value <= 0 && !(p.extra ?? 0),
        tip: tip.map(boldParts),
        aria: tip.map((l) => l.replace(/\*\*/g, '')).join('. '),
      };
    });
  });

  onFocus(): void {
    if (this.hover() === null) {
      const h = this.highlight();
      this.hover.set(h >= 0 ? h : this.points().length - 1);
    }
  }

  onKey(e: KeyboardEvent): void {
    const n = this.points().length;
    if (!n) return;
    const cur = this.active() ?? n - 1;
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, Home: 0, End: n - 1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      this.hover.set(Math.min(n - 1, Math.max(0, next)));
    } else if (e.key === 'Escape') {
      this.hover.set(null);
    }
  }

  /** A finger "leaves" right after the tap: keep its tooltip until the next tap. */
  onLeave(e: PointerEvent): void {
    if (e.pointerType === 'mouse') this.hover.set(null);
  }

  private num(n: number): string {
    return formatNumber(n, this.locale, '1.0-2');
  }
}

/** Step of the gridlines: a round number close to `raw` (whole numbers for counts). */
function niceStep(raw: number, integer: boolean): number {
  if (!(raw > 0)) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 7.5, 8, 10].find((c) => c * mag >= raw * 0.9) ?? 10;
  const step = m * mag;
  return integer ? Math.max(1, Math.ceil(step)) : step;
}

function boldParts(line: string): { text: string; bold: boolean }[] {
  return line.split('**').map((text, i) => ({ text, bold: i % 2 === 1 })).filter((p) => p.text);
}
