import { Component, DestroyRef, ElementRef, LOCALE_ID, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { DecimalPipe, formatNumber } from '@angular/common';

export interface ChartPoint {
  /** x label (already formatted, e.g. "12/09") */
  label: string;
  value: number | null;
  /** Horizontal position from 0 (left) to 1 (right), e.g. the date within a period; evenly spread without it. */
  at?: number;
}

let nextId = 0;

/**
 * Responsive SVG line chart (no external libs). Null values are skipped. It is drawn at the real width of
 * its box, so texts and dots keep their shape.
 *
 * - `classic` (default): left axis with three values, a dot per point and the point labels below.
 * - `trend`: the style of "Mi progreso": area with a gradient, no axis (the top value, and the target or
 *   the lowest value, written on the left), dashed `target` line, a dark tag over the last point and
 *   optional `axisLabels` spread under the chart.
 */
@Component({
  selector: 'app-line-chart',
  imports: [DecimalPipe],
  template: `
    @if (valid().length < minPoints()) {
      <div class="chart-empty">{{ emptyText() }}</div>
    } @else {
      <svg
        class="chart"
        [class.trend]="variant() === 'trend'"
        [attr.viewBox]="'0 0 ' + W() + ' ' + H()"
        [attr.preserveAspectRatio]="measured() ? null : 'none'"
        [style.height.px]="H()"
        role="img"
        [attr.aria-label]="label() || unit()"
      >
        @if (variant() === 'trend') {
          <defs>
            <linearGradient [attr.id]="gid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-opacity="0.28" [style.stop-color]="color()" />
              <stop offset="1" stop-opacity="0" [style.stop-color]="color()" />
            </linearGradient>
          </defs>
          @for (y of grid(); track $index) {
            <line x1="0" [attr.x2]="W()" [attr.y1]="y" [attr.y2]="y" class="grid" />
          }
          <path [attr.d]="area()" class="t-area" [style.fill]="'url(#' + gid + ')'" />
          @if (targetY(); as ty) {
            <line x1="0" [attr.x2]="W()" [attr.y1]="ty" [attr.y2]="ty" class="target" />
          }
          <path [attr.d]="line()" class="t-line" [style.stroke]="color()" />
          @for (p of coords(); track $index) {
            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="10" class="hit">
              <title>{{ p.label }}: {{ p.value | number: '1.0-2' }} {{ unit() }}</title>
            </circle>
          }
          @for (t of sideLabels(); track $index) {
            <text x="0" [attr.y]="t.y" class="tick" [class.ok]="t.target">{{ t.text }}</text>
          }
          @if (last(); as l) {
            <circle [attr.cx]="l.x" [attr.cy]="l.y" r="6" class="end" [style.stroke]="color()" />
            @if (tag(); as t) {
              <g class="tag" aria-hidden="true">
                <rect [attr.x]="t.x" [attr.y]="t.y" [attr.width]="t.w" height="26" rx="8" />
                <text [attr.x]="t.x + t.w / 2" [attr.y]="t.y + 17" text-anchor="middle">{{ t.text }}</text>
              </g>
            }
          }
        } @else {
          @for (t of ticks(); track $index) {
            <line [attr.x1]="PAD_L" [attr.x2]="W() - PAD_R" [attr.y1]="t.y" [attr.y2]="t.y" class="grid" />
            <text [attr.x]="PAD_L - 6" [attr.y]="t.y + 4" class="tick" text-anchor="end">{{ t.value | number: '1.0-1' }}</text>
          }
          <path [attr.d]="area()" class="area" [style.fill]="color()" />
          <path [attr.d]="line()" class="line" [style.stroke]="color()" />
          @for (p of coords(); track $index) {
            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="3.5" [style.fill]="color()">
              <title>{{ p.label }}: {{ p.value | number: '1.0-2' }} {{ unit() }}</title>
            </circle>
          }
          @for (p of xLabels(); track $index; let lastLabel = $last) {
            <!-- The last label ends at the right edge instead of being cut. -->
            <text [attr.x]="lastLabel ? W() - 1 : p.x" [attr.y]="H() - 6" class="tick" [attr.text-anchor]="lastLabel ? 'end' : 'middle'">{{ p.label }}</text>
          }
        }
      </svg>
      @if (axisLabels(); as labels) {
        <div class="xl" aria-hidden="true">
          @for (l of labels; track $index) {
            <span>{{ l }}</span>
          }
        </div>
      }
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    .chart { display: block; width: 100%; overflow: visible; }
    .grid { stroke: var(--ink-100); stroke-width: 1; }
    .tick { fill: var(--text-subtle); font-size: 11px; font-family: Inter, sans-serif; }
    .line { fill: none; stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
    .area { opacity: 0.08; stroke: none; }
    .chart-empty { color: var(--text-subtle); font-size: 0.88rem; padding: 36px 0; text-align: center; }

    /* trend */
    .t-area { stroke: none; }
    .t-line { fill: none; stroke-width: 3; stroke-linejoin: round; stroke-linecap: round; }
    .target { stroke: var(--success); stroke-width: 1.5; stroke-dasharray: 4 5; }
    .hit { fill: transparent; }
    .end { fill: var(--surface); stroke-width: 3; }
    /* A thin edge of the card's colour keeps it clean where it sits over the line. */
    .tag rect { fill: var(--inverse); stroke: var(--surface); stroke-width: 2; }
    .tag text { fill: var(--on-dark-1); font-size: 11.5px; font-weight: 700; font-family: Inter, sans-serif; }
    svg .tick.ok { fill: var(--success); }
    .trend .tick { font-size: 10px; }
    .xl {
      display: flex; justify-content: space-between; gap: 8px; margin-top: 4px;
      font-size: 11px; line-height: 16px; color: var(--text-subtle); white-space: nowrap;
    }
  `,
})
export class LineChart {
  private readonly locale = inject(LOCALE_ID);

  readonly points = input<ChartPoint[]>([]);
  readonly unit = input('');
  readonly color = input('var(--brand)');
  readonly emptyText = input('Necesitas al menos dos registros para ver la evolución.');
  /** Plot height in px. */
  readonly height = input(220);
  readonly variant = input<'classic' | 'trend'>('classic');
  /** Accessible name (default: the unit). */
  readonly label = input('');
  /** trend: dashed line at this value (e.g. the goal weight); null = none. */
  readonly target = input<number | null>(null);
  /** trend: labels spread evenly under the chart (e.g. the dates of the period). */
  readonly axisLabels = input<string[] | null>(null);
  /** Smallest range of the vertical scale, so small changes don't fill the whole height. */
  readonly minSpan = input(0);

  readonly PAD_L = 42;
  readonly PAD_R = 12;
  private readonly PAD_T = 12;
  private readonly PAD_B = 26;

  readonly gid = `lc-grad-${++nextId}`;

  /** Width of the box (0 until it has been measured: then the 640 px drawing is stretched). */
  private readonly width = signal(0);
  readonly measured = computed(() => this.width() > 0);
  readonly W = computed(() => this.width() || 640);
  readonly H = computed(() => this.height());

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.width.set(Math.round(host.clientWidth));
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect.width ?? 0);
        if (w !== this.width()) this.width.set(w);
      });
      ro.observe(host);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  readonly valid = computed(() => this.points().filter((p) => p.value !== null && p.value !== undefined));

  /** trend shows a single point (with its tag); classic needs a line. */
  readonly minPoints = computed(() => (this.variant() === 'trend' ? 1 : 2));

  private readonly range = computed(() => {
    const values = this.valid().map((p) => p.value as number);
    const t = this.variant() === 'trend' ? this.target() : null;
    if (t !== null) values.push(t);
    let min = Math.min(...values);
    let max = Math.max(...values);
    const span = Math.max(this.minSpan(), 0);
    if (max - min < span) {
      const mid = (max + min) / 2;
      min = mid - span / 2;
      max = mid + span / 2;
    }
    if (min === max) {
      min -= 1;
      max += 1;
    }
    if (this.variant() === 'trend') return { min, max };
    const pad = (max - min) * 0.1;
    return { min: min - pad, max: max + pad };
  });

  /** trend: top and bottom of the scale (the area goes down to the bottom of the box). */
  private readonly trendY = computed(() => ({ top: 24, bottom: this.H() - 32 }));

  private yOf(v: number): number {
    const { min, max } = this.range();
    if (this.variant() === 'trend') {
      const { top, bottom } = this.trendY();
      return bottom - ((v - min) / (max - min)) * (bottom - top);
    }
    const h = this.H() - this.PAD_T - this.PAD_B;
    return this.PAD_T + h - ((v - min) / (max - min)) * h;
  }

  readonly coords = computed(() => {
    const pts = this.valid();
    const trend = this.variant() === 'trend';
    const left = trend ? 1 : this.PAD_L;
    const right = trend ? this.W() - 2 : this.W() - this.PAD_R;
    const w = right - left;
    const spread = pts.every((p) => p.at !== undefined && p.at !== null);
    return pts.map((p, i) => {
      const f = spread ? Math.min(1, Math.max(0, p.at as number)) : pts.length === 1 ? (trend ? 1 : 0.5) : i / (pts.length - 1);
      return { x: left + f * w, y: this.yOf(p.value as number), label: p.label, value: p.value as number };
    });
  });

  readonly line = computed(() => this.coords().map((c, i) => `${i === 0 ? 'M' : 'L'}${r(c.x)},${r(c.y)}`).join(' '));

  readonly area = computed(() => {
    const c = this.coords();
    if (c.length === 0) return '';
    const bottom = this.variant() === 'trend' ? this.H() - 10 : this.H() - this.PAD_B;
    return `${this.line()} L${r(c[c.length - 1].x)},${bottom} L${r(c[0].x)},${bottom} Z`;
  });

  readonly ticks = computed(() => {
    const { min, max } = this.range();
    const h = this.H() - this.PAD_T - this.PAD_B;
    return [0, 0.5, 1].map((f) => ({ y: this.PAD_T + h - f * h, value: min + f * (max - min) }));
  });

  /** Point labels that fit (about one every 70 px), always the last one. */
  readonly xLabels = computed(() => {
    const c = this.coords();
    const fit = Math.max(2, Math.floor((this.W() - this.PAD_L) / 70));
    const step = Math.max(1, Math.ceil(c.length / fit));
    return c.filter((_, i) => i % step === 0 || i === c.length - 1);
  });

  // ── trend ───────────────────────────────────────────────────────────────

  /** Three faint guide lines, like the mockup (20, 60 and 100 in a 150 px chart). */
  readonly grid = computed(() => {
    const { top, bottom } = this.trendY();
    const a = top - 4;
    const b = bottom - 18;
    return [a, (a + b) / 2, b];
  });

  readonly targetY = computed(() => {
    const t = this.target();
    return this.variant() === 'trend' && t !== null ? this.yOf(t) : null;
  });

  /** Top value above its level; the target (green) or, without it, the lowest value below its level. */
  readonly sideLabels = computed(() => {
    const values = this.valid().map((p) => p.value as number);
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    const out: { y: number; text: string; target: boolean }[] = [];
    if (lo < hi) out.push({ y: this.yOf(hi) - 9, text: this.num(hi), target: false });
    const t = this.target();
    if (t !== null) {
      out.push({ y: this.yOf(t) - 6, text: this.num(t), target: true });
    } else if (lo < hi) {
      out.push({ y: this.yOf(lo) + 16, text: this.num(lo), target: false });
    }
    return out;
  });

  readonly last = computed(() => {
    const c = this.coords();
    return c.length ? c[c.length - 1] : null;
  });

  /**
   * Dark tag with the last value, on the free side of the point: above it and clear of the line if there is
   * room, else below it; on a steep line with no free spot, just above the point.
   */
  readonly tag = computed(() => {
    const l = this.last();
    if (!l) return null;
    const text = `${this.num(l.value)}${this.unit() ? ' ' + this.unit() : ''}`;
    const w = Math.round(text.length * 6.6 + 24);
    const h = 26;
    const W = this.W();
    const x = Math.min(Math.max(0, l.x > W / 2 ? l.x - 16 - w : l.x + 16), W - w);
    const span = this.lineSpan(x, x + w);
    const above = Math.min(l.y - 18 - h, span ? span.top - 8 - h : Infinity);
    if (above >= 0) return { x, y: above, w, text };
    const below = Math.max(l.y + 18, span ? span.bottom + 8 : -Infinity);
    if (below + h <= this.H() - 4) return { x, y: below, w, text };
    return { x, y: Math.max(0, l.y - 18 - h), w, text };
  });

  /** Highest and lowest y of the line between x0 and x1 (null if it doesn't pass there). */
  private lineSpan(x0: number, x1: number): { top: number; bottom: number } | null {
    const c = this.coords();
    const ys: number[] = c.filter((p) => p.x >= x0 && p.x <= x1).map((p) => p.y);
    for (let i = 1; i < c.length; i++) {
      const a = c[i - 1];
      const b = c[i];
      for (const x of [x0, x1]) {
        if (x > a.x && x < b.x) ys.push(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x));
      }
    }
    return ys.length ? { top: Math.min(...ys), bottom: Math.max(...ys) } : null;
  }

  private num(n: number): string {
    return formatNumber(n, this.locale, '1.0-1');
  }
}

const r = (n: number) => Math.round(n * 10) / 10;
