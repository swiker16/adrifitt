import { Component, computed, input, output } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ExerciseProgress, ExerciseProgressPoint, WorkoutLog } from '../models/workout-log.model';
import { streakWeeks } from '../utils/weeks';

interface WeekBar {
  start: Date;
  label: string;
  volume: number;
  sessions: number;
  current: boolean;
  pct: number;
}

interface ExerciseCard {
  name: string;
  sessions: number;
  lastDate: string;
  best: number;
  current: number;
  /** % change of the strength metric vs ~4 weeks before the last session (or the first one). */
  pct: number | null;
  trend: 'up' | 'flat' | 'down' | null;
  spark: string;
  usesRm: boolean;
}

interface RecordItem {
  exercise: string;
  date: string;
  value: number;
  kind: 'peso' | '1RM';
}

const DAY = 86_400_000;

/** Plain 'YYYY-MM-DD' (or date-time) as a local date, without timezone shifts. */
function toDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(iso);
}

function weekStart(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

/** Strength of a session: estimated 1RM when reps were logged, otherwise the top weight. */
const metric = (p: ExerciseProgressPoint) => p.estimatedOneRepMaxKg ?? p.maxWeightKg;

/**
 * "Panel de cargas": how training is going at a glance (sessions, weekly volume, records, streak),
 * the trend of every exercise and the latest records. Used by the client (Mi progreso) and the
 * trainer (client file → Progreso).
 */
@Component({
  selector: 'app-loads-dashboard',
  imports: [MatIconModule, DatePipe, DecimalPipe],
  template: `
    <div class="kpis">
      <div class="kpi">
        <span class="k-label"><mat-icon>event_available</mat-icon> Entrenos</span>
        <strong>{{ kpis().sessions4 }}</strong>
        <small>últimas 4 semanas
          @if (kpis().sessionsDiff !== 0) {
            <em [class.up]="kpis().sessionsDiff > 0" [class.down]="kpis().sessionsDiff < 0">{{ kpis().sessionsDiff > 0 ? '+' : '' }}{{ kpis().sessionsDiff }} vs antes</em>
          }
        </small>
      </div>
      <div class="kpi">
        <span class="k-label"><mat-icon>stacked_bar_chart</mat-icon> Volumen</span>
        <strong>{{ kg(kpis().weekVolume) }}</strong>
        <small>esta semana · media {{ kg(kpis().avgVolume) }}</small>
      </div>
      <div class="kpi">
        <span class="k-label"><mat-icon>emoji_events</mat-icon> Récords</span>
        <strong>{{ kpis().records30 }}</strong>
        <small>últimos 30 días</small>
      </div>
      <div class="kpi">
        <span class="k-label"><mat-icon>local_fire_department</mat-icon> Racha</span>
        <strong>{{ kpis().streak }} <span class="unit">{{ kpis().streak === 1 ? 'semana' : 'semanas' }}</span></strong>
        <small>seguidas entrenando</small>
      </div>
    </div>

    <div class="block">
      <div class="block-head">
        <h3>Volumen por semana</h3>
        <span class="muted">kg levantados (peso × reps)</span>
      </div>
      <div class="weeks" role="img" [attr.aria-label]="'Volumen de las últimas ' + weeks().length + ' semanas'">
        @for (w of weeks(); track w.label) {
          <div class="week" [class.current]="w.current" [title]="'Semana del ' + w.label + ': ' + kg(w.volume) + ' · ' + w.sessions + (w.sessions === 1 ? ' entreno' : ' entrenos')">
            <span class="w-count">{{ w.sessions || '' }}</span>
            <div class="w-track"><div class="w-bar" [style.height.%]="w.pct"></div></div>
            <span class="w-label">{{ w.label }}</span>
          </div>
        }
      </div>
      <p class="hint">El número encima de cada barra son los entrenos de esa semana.</p>
    </div>

    <div class="block">
      <div class="block-head">
        <h3>Ejercicios</h3>
        <span class="muted">Tendencia del último mes · toca uno para ver su detalle</span>
      </div>
      <div class="ex-grid">
        @for (e of cards(); track e.name) {
          <button type="button" class="ex-card" (click)="pick.emit(e.name)">
            <div class="ex-top">
              <strong class="ex-name">{{ e.name }}</strong>
              @if (e.trend) {
                <span class="trend" [class]="e.trend">
                  <mat-icon>{{ e.trend === 'up' ? 'trending_up' : e.trend === 'down' ? 'trending_down' : 'trending_flat' }}</mat-icon>
                  {{ e.pct! > 0 ? '+' : '' }}{{ e.pct | number: '1.0-1' }}%
                </span>
              }
            </div>
            @if (e.spark) {
              <svg class="spark" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
                <polyline [attr.points]="e.spark" vector-effect="non-scaling-stroke" />
              </svg>
            }
            <div class="ex-nums">
              <span><b>{{ e.current | number: '1.0-1' }} kg</b> {{ e.usesRm ? '1RM est.' : 'máx.' }}</span>
              <span>peso máx. {{ e.best | number: '1.0-2' }} kg</span>
            </div>
            <div class="ex-meta">{{ e.sessions }} {{ e.sessions === 1 ? 'sesión' : 'sesiones' }} · última {{ e.lastDate | date: 'd MMM' }}</div>
          </button>
        }
      </div>
      @if (allCards().length > limit) {
        <p class="hint">Se muestran los {{ limit }} ejercicios que más has entrenado.</p>
      }
    </div>

    @if (records().length > 0) {
      <div class="block">
        <div class="block-head"><h3>Últimos récords</h3></div>
        <ul class="records">
          @for (r of records(); track r.exercise + r.date + r.kind) {
            <li>
              <mat-icon>emoji_events</mat-icon>
              <span class="r-name">{{ r.exercise }}</span>
              <b>{{ r.value | number: '1.0-1' }} kg</b>
              <span class="r-kind">{{ r.kind === '1RM' ? '1RM est.' : 'peso' }}</span>
              <span class="r-date">{{ r.date | date: 'd MMM' }}</span>
            </li>
          }
        </ul>
      </div>
    }
  `,
  styles: `
    :host { display: grid; gap: 18px; min-width: 0; }
    .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
    .kpi { background: var(--surface-2); border: 1px solid var(--border); border-radius: 16px; padding: 12px 14px; display: grid; gap: 2px; min-width: 0; }
    .k-label { display: flex; align-items: center; gap: 6px; font-size: .78rem; color: var(--text-muted); font-weight: 600; }
    .k-label mat-icon { font-size: 17px; width: 17px; height: 17px; color: var(--brand); flex-shrink: 0; }
    .kpi strong { font: 800 1.45rem 'Sora', sans-serif; letter-spacing: -.03em; color: var(--text); }
    .kpi .unit { font-size: .85rem; font-weight: 600; color: var(--text-muted); }
    .kpi small { font-size: .74rem; color: var(--text-subtle); }
    .kpi em, .up, .down { font-style: normal; font-weight: 700; }
    .up { color: var(--success-fg); }
    .down { color: var(--danger-fg); }

    .block { display: grid; gap: 10px; min-width: 0; }
    .block-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
    .block-head h3 { margin: 0; font-size: 1rem; }
    .muted { color: var(--text-muted); font-size: .8rem; }
    .hint { margin: 0; color: var(--text-subtle); font-size: .76rem; }

    .weeks { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; align-items: end; }
    .week { display: grid; grid-template-rows: auto 120px auto; justify-items: center; gap: 4px; min-width: 0; }
    .w-count { font-size: .7rem; font-weight: 700; color: var(--text-muted); min-height: 1em; }
    .w-track { width: 100%; max-width: 34px; height: 120px; display: flex; align-items: flex-end; background: var(--surface-2); border-radius: 8px; overflow: hidden; }
    .w-bar { width: 100%; background: color-mix(in srgb, var(--brand) 55%, transparent); border-radius: 8px 8px 0 0; min-height: 0; transition: height .3s; }
    .week.current .w-bar { background: var(--brand); }
    .w-label { font-size: .66rem; color: var(--text-subtle); white-space: nowrap; }
    .week.current .w-label { color: var(--text); font-weight: 700; }

    .ex-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; }
    .ex-card {
      all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: 6px; min-width: 0; padding: 12px 14px;
      border: 1px solid var(--border); border-radius: 16px; background: var(--surface); transition: border-color .2s, transform .2s;
    }
    .ex-card:hover, .ex-card:focus-visible { border-color: var(--brand); }
    .ex-card:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
    .ex-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
    .ex-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .92rem; color: var(--text); }
    .trend { display: inline-flex; align-items: center; gap: 2px; font-size: .78rem; font-weight: 700; flex-shrink: 0; padding: 2px 8px; border-radius: 999px; }
    .trend mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .trend.up { color: var(--success-fg); background: var(--success-bg); }
    .trend.down { color: var(--danger-fg); background: var(--danger-bg); }
    .trend.flat { color: var(--text-muted); background: var(--surface-2); }
    .spark { width: 100%; height: 34px; display: block; }
    .spark polyline { fill: none; stroke: var(--brand); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .ex-nums { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: .8rem; color: var(--text-muted); }
    .ex-nums b { color: var(--text); font-size: .9rem; }
    .ex-meta { font-size: .74rem; color: var(--text-subtle); }

    .records { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
    .records li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto auto; align-items: center; gap: 8px; font-size: .86rem; padding: 8px 10px; border-radius: 12px; background: var(--surface-2); }
    .records mat-icon { color: #F5B301; font-size: 18px; width: 18px; height: 18px; }
    .r-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .r-kind, .r-date { color: var(--text-muted); font-size: .76rem; white-space: nowrap; }

    @media (max-width: 720px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .kpi strong { font-size: 1.25rem; }
    }
    @media (max-width: 480px) {
      .weeks { gap: 3px; }
      .week:nth-child(odd):not(.current) .w-label { visibility: hidden; }
      .w-track { height: 96px; }
      .week { grid-template-rows: auto 96px auto; }
      .ex-grid { grid-template-columns: minmax(0, 1fr); }
      .records li { grid-template-columns: auto minmax(0, 1fr) auto auto; }
      .r-kind { display: none; }
    }
  `,
})
export class LoadsDashboard {
  readonly logs = input<WorkoutLog[]>([]);
  readonly progress = input<ExerciseProgress[]>([]);
  /** Weeks in the volume chart. */
  readonly weekCount = input(12);
  /** An exercise card was tapped. */
  readonly pick = output<string>();

  readonly limit = 8;

  readonly weeks = computed<WeekBar[]>(() => {
    const now = weekStart(new Date());
    const n = this.weekCount();
    const bars: WeekBar[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const start = new Date(now);
      start.setDate(start.getDate() - i * 7);
      bars.push({ start, label: `${start.getDate()}/${start.getMonth() + 1}`, volume: 0, sessions: 0, current: i === 0, pct: 0 });
    }
    for (const l of this.logs()) {
      const ws = weekStart(toDate(l.performedOn)).getTime();
      const bar = bars.find((b) => b.start.getTime() === ws);
      if (bar) {
        bar.volume += l.totalVolumeKg || 0;
        bar.sessions++;
      }
    }
    const max = Math.max(...bars.map((b) => b.volume), 1);
    bars.forEach((b) => (b.pct = b.volume > 0 ? Math.max(4, (b.volume / max) * 100) : 0));
    return bars;
  });

  /** Records (top weight or estimated 1RM above every earlier session), newest first. */
  private readonly allRecords = computed<RecordItem[]>(() => {
    const out: RecordItem[] = [];
    for (const ex of this.progress()) {
      let bestW = -Infinity;
      let bestRm = -Infinity;
      [...ex.points].sort((a, b) => a.date.localeCompare(b.date)).forEach((p, i) => {
        const rm = p.estimatedOneRepMaxKg;
        if (i > 0 && rm != null && rm > bestRm) out.push({ exercise: ex.exerciseName, date: p.date, value: rm, kind: '1RM' });
        else if (i > 0 && p.maxWeightKg > bestW) out.push({ exercise: ex.exerciseName, date: p.date, value: p.maxWeightKg, kind: 'peso' });
        bestW = Math.max(bestW, p.maxWeightKg);
        if (rm != null) bestRm = Math.max(bestRm, rm);
      });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date));
  });

  readonly records = computed(() => this.allRecords().slice(0, 5));

  readonly kpis = computed(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysAgo = (iso: string) => Math.round((today.getTime() - toDate(iso).getTime()) / DAY);
    const logs = this.logs();
    const sessions4 = logs.filter((l) => daysAgo(l.performedOn) < 28).length;
    const prev4 = logs.filter((l) => daysAgo(l.performedOn) >= 28 && daysAgo(l.performedOn) < 56).length;
    const weeks = this.weeks();
    const last4 = weeks.slice(-4);
    // streak: consecutive weeks with a workout, counting from this week (or last week if this one is still
    // empty), over every session (not only the weeks of the chart), like the streak of Mi progreso
    const streak = streakWeeks(logs.map((l) => l.performedOn), today).current;
    return {
      sessions4,
      sessionsDiff: prev4 > 0 || sessions4 > 0 ? sessions4 - prev4 : 0,
      weekVolume: weeks[weeks.length - 1]?.volume ?? 0,
      avgVolume: last4.reduce((s, w) => s + w.volume, 0) / Math.max(last4.length, 1),
      records30: this.allRecords().filter((r) => daysAgo(r.date) < 30).length,
      streak,
    };
  });

  readonly allCards = computed<ExerciseCard[]>(() =>
    this.progress()
      .filter((e) => e.points.length > 0)
      .map((e) => {
        const pts = [...e.points].sort((a, b) => a.date.localeCompare(b.date));
        const usesRm = pts.some((p) => p.estimatedOneRepMaxKg != null);
        const val = (p: ExerciseProgressPoint) => (usesRm ? metric(p) : p.maxWeightKg);
        const last = pts[pts.length - 1];
        const lastT = toDate(last.date).getTime();
        const ref = [...pts].reverse().find((p) => lastT - toDate(p.date).getTime() >= 28 * DAY) ?? pts[0];
        const pct = pts.length > 1 && val(ref) > 0 ? ((val(last) - val(ref)) / val(ref)) * 100 : null;
        const recent = pts.slice(-10).map(val);
        const lo = Math.min(...recent);
        const hi = Math.max(...recent);
        const spark = recent.length > 1
          ? recent.map((v, i) => `${((i / (recent.length - 1)) * 100).toFixed(1)},${(hi === lo ? 16 : 29 - ((v - lo) / (hi - lo)) * 26).toFixed(1)}`).join(' ')
          : '';
        return {
          name: e.exerciseName,
          sessions: pts.length,
          lastDate: last.date,
          best: Math.max(...pts.map((p) => p.maxWeightKg)),
          current: val(last),
          pct,
          trend: pct == null ? null : pct > 1 ? 'up' : pct < -1 ? 'down' : 'flat',
          spark,
          usesRm,
        } satisfies ExerciseCard;
      })
      .sort((a, b) => b.sessions - a.sessions || b.lastDate.localeCompare(a.lastDate)),
  );

  readonly cards = computed(() => this.allCards().slice(0, this.limit));

  kg(v: number): string {
    if (v >= 10000) return (v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' t';
    return Math.round(v).toLocaleString('es-ES') + ' kg';
  }
}
