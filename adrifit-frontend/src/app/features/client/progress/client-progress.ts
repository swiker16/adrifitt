import { Component, DestroyRef, ElementRef, LOCALE_ID, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, formatDate, formatNumber } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { ReportService } from '../../../core/services/report.service';
import { WorkoutLogService } from '../../../core/services/workout-log.service';
import { PhotoService } from '../../../core/services/photo.service';
import { LineChart, ChartPoint } from '../../../shared/components/line-chart';
import { BarChart, BarPoint } from '../../../shared/components/bar-chart';
import { SecureImg } from '../../../shared/components/secure-img';
import { WeeklyReport } from '../../../shared/models/report.model';
import { ExerciseProgress, ExerciseProgressPoint, WorkoutLog } from '../../../shared/models/workout-log.model';
import { PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';
import { PhotoLightbox } from '../report/photo-lightbox';
import { LoadsDashboard } from '../../../shared/components/loads-dashboard';
import {
  PERIODS, PERIOD_WEEKS, Period, change, periodStart, streakWeeks, toDate, waistOf, weeklyBest,
} from './progress.utils';

type SecondaryMetric = 'energy' | 'diet' | 'training';

interface StrengthRow extends ExerciseProgressPoint {
  prWeight: boolean;
  prOneRm: boolean;
}

/** Wraps a request so a single failing endpoint doesn't break the whole page. */
function safe<T>(obs: Observable<T>, fallback: T): Observable<{ data: T; failed: boolean }> {
  return obs.pipe(
    map((data) => ({ data, failed: false })),
    catchError(() => of({ data: fallback, failed: true })),
  );
}

const POSE_ORDER: PhotoPose[] = ['FRONT', 'SIDE', 'BACK', 'OTHER'];

@Component({
  selector: 'app-client-progress',
  imports: [MatIconModule, DatePipe, DecimalPipe, RouterLink, LineChart, BarChart, SecureImg, PhotoLightbox, LoadsDashboard],
  templateUrl: './client-progress.html',
  styleUrl: './client-progress.scss',
})
export class ClientProgress {
  private readonly reportService = inject(ReportService);
  private readonly logService = inject(WorkoutLogService);
  private readonly photoService = inject(PhotoService);
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly loading = signal(true);
  readonly partialError = signal(false);
  readonly reports = signal<WeeklyReport[]>([]);
  readonly strength = signal<ExerciseProgress[]>([]);
  readonly logs = signal<WorkoutLog[]>([]);
  readonly photos = signal<ProgressPhoto[]>([]);

  readonly secondary = signal<SecondaryMetric>('energy');
  readonly selectedExercise = signal<string | null>(null);

  // ── Period ──────────────────────────────────────────────────────────────

  readonly periods = PERIODS;
  readonly period = signal<Period>('3M');
  readonly weeks = computed(() => PERIOD_WEEKS[this.period()]);
  private readonly now = new Date();
  /** Monday of the first week of the period. */
  readonly start = computed(() => periodStart(this.weeks(), this.now));
  readonly periodLabel = computed(() => `Últimas ${this.weeks()} semanas`);

  /** Wide screens: taller weight chart. */
  readonly wide = signal(false);

  /** Reports oldest → newest. */
  readonly sortedReports = computed(() =>
    [...this.reports()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
  );
  readonly periodReports = computed(() => {
    const s = this.start().getTime();
    return this.sortedReports().filter((r) => toDate(r.createdAt).getTime() >= s);
  });

  /** Dates under the weight chart: the start of the period, two in between and today. */
  readonly axisLabels = computed(() => {
    const s = this.start().getTime();
    const span = this.now.getTime() - s;
    return [0, 1 / 3, 2 / 3].map((f) => this.dayMonth(new Date(s + f * span))).concat('Hoy');
  });

  // ── Weight and waist ────────────────────────────────────────────────────

  readonly weightPoints = computed<ChartPoint[]>(() =>
    this.periodReports()
      .filter((r) => r.weight != null)
      .map((r) => ({ label: this.dayMonth(toDate(r.createdAt)), value: r.weight, at: this.at(r.createdAt) })),
  );
  readonly currentWeight = computed(() => this.latest((r) => r.weight));
  readonly weightChange = computed(() => change(this.weightPoints().map((p) => p.value as number)));
  readonly weightAria = computed(() => this.chartAria('Peso corporal', this.weightPoints(), 'kg'));

  readonly waistPoints = computed<ChartPoint[]>(() =>
    this.periodReports()
      .map((r) => ({ r, v: waistOf(r) }))
      .filter((x) => x.v != null)
      .map(({ r, v }) => ({ label: this.dayMonth(toDate(r.createdAt)), value: v, at: this.at(r.createdAt) })),
  );
  readonly hasWaist = computed(() => this.sortedReports().some((r) => waistOf(r) != null));
  readonly currentWaist = computed(() => this.latest(waistOf));
  readonly waistChange = computed(() => change(this.waistPoints().map((p) => p.value as number)));
  readonly waistAria = computed(() => this.chartAria('Cintura', this.waistPoints(), 'cm'));

  /** Body fat: only old check-ins have it. */
  readonly fatPoints = computed<ChartPoint[]>(() =>
    this.periodReports()
      .filter((r) => r.bodyFat != null)
      .map((r) => ({ label: this.dayMonth(toDate(r.createdAt)), value: r.bodyFat ?? null, at: this.at(r.createdAt) })),
  );
  readonly fatAria = computed(() => this.chartAria('Grasa corporal', this.fatPoints(), '%'));

  // ── Training streak ─────────────────────────────────────────────────────

  readonly streak = computed(() => streakWeeks(this.logs().map((l) => l.performedOn), this.now));
  readonly periodSessions = computed(() => {
    const s = this.start().getTime();
    return this.logs().filter((l) => toDate(l.performedOn).getTime() >= s).length;
  });

  // ── Energy and adherence (check-ins) ────────────────────────────────────

  readonly secondaryAvailable = computed<SecondaryMetric[]>(() => {
    const r = this.periodReports();
    const out: SecondaryMetric[] = [];
    if (r.some((x) => x.energyLevel != null)) out.push('energy');
    if (r.some((x) => x.dietAdherence != null)) out.push('diet');
    if (r.some((x) => x.trainingAdherence != null)) out.push('training');
    return out;
  });
  /** Selected metric, falling back to the first one that has data. */
  readonly secondaryMetric = computed<SecondaryMetric>(() => {
    const avail = this.secondaryAvailable();
    return avail.includes(this.secondary()) ? this.secondary() : (avail[0] ?? 'energy');
  });
  readonly secondaryLabels: Record<SecondaryMetric, string> = { energy: 'Energía', diet: 'Dieta', training: 'Entreno' };

  readonly secondaryPoints = computed<BarPoint[]>(() => {
    const metric = this.secondaryMetric();
    const pick = (r: WeeklyReport) =>
      metric === 'energy' ? r.energyLevel : metric === 'diet' ? r.dietAdherence : r.trainingAdherence;
    return this.periodReports()
      .filter((r) => pick(r) != null)
      .map((r) => ({ label: this.dayMonth(toDate(r.createdAt)), value: pick(r) ?? 0 }));
  });

  readonly secondaryAvg = computed(() => {
    const pts = this.secondaryPoints().filter((p) => p.value > 0);
    return pts.length ? pts.reduce((s, p) => s + p.value, 0) / pts.length : null;
  });

  /** Check-ins of the period with photos, newest first (for "Fotos de mis seguimientos"). */
  readonly reportsWithPhotos = computed(() =>
    [...this.periodReports()].reverse().filter((r) => r.photos.length > 0).slice(0, 8),
  );

  readonly lbPhotos = signal<ProgressPhoto[]>([]);
  readonly lbTitle = signal('');
  readonly lbIndex = signal<number | null>(null);

  // ── Strength ────────────────────────────────────────────────────────────

  /** Place of each exercise in its most recent session (the first of a routine day comes first). */
  private readonly sessionOrder = computed(() => {
    const order = new Map<string, number>();
    const newest = [...this.logs()].sort((a, b) => b.performedOn.localeCompare(a.performedOn));
    for (const l of newest) l.exercises.forEach((e, i) => order.has(e.exerciseName) || order.set(e.exerciseName, i));
    return order;
  });

  /** Every exercise with sessions: the most trained in the period first, then in the order they are done. */
  readonly exerciseOptions = computed(() => {
    const s = this.start().getTime();
    const order = this.sessionOrder();
    const place = (name: string) => order.get(name) ?? Number.MAX_SAFE_INTEGER;
    return this.strength()
      .filter((e) => e.points.length > 0)
      .map((e) => ({ e, inPeriod: e.points.filter((p) => toDate(p.date).getTime() >= s).length }))
      .sort(
        (a, b) =>
          b.inPeriod - a.inPeriod ||
          b.e.points.length - a.e.points.length ||
          place(a.e.exerciseName) - place(b.e.exerciseName) ||
          a.e.exerciseName.localeCompare(b.e.exerciseName, 'es'),
      )
      .map((x) => x.e);
  });

  readonly currentExercise = computed<ExerciseProgress | null>(() => {
    const name = this.selectedExercise();
    const opts = this.exerciseOptions();
    return opts.find((e) => e.exerciseName === name) ?? opts[0] ?? null;
  });

  private readonly strengthWeeks = computed(() => {
    const ex = this.currentExercise();
    return ex ? weeklyBest(ex.points, this.start(), this.weeks()) : [];
  });

  /** The estimated 1RM when the sessions have reps; only the top weight otherwise. */
  readonly usesRm = computed(() => {
    const s = this.start().getTime();
    return (this.currentExercise()?.points ?? []).some(
      (p) => p.estimatedOneRepMaxKg != null && toDate(p.date).getTime() >= s,
    );
  });

  /**
   * One bar a week. The bars start at three quarters of the lowest week (there is no axis: the real
   * numbers are in the tooltip and below), so a few kilos of progress can be seen.
   */
  readonly strengthBars = computed<BarPoint[]>(() => {
    const what = this.usesRm() ? 'máximo estimado' : 'peso máximo';
    const weeks = this.strengthWeeks();
    const values = weeks.map((w) => w.value).filter((v): v is number => v !== null);
    const base = values.length ? Math.floor(Math.min(...values) * 0.75) : 0;
    return weeks.map((w) => {
      const title = 'Semana del ' + this.dayMonth(w.start);
      return {
        label: title,
        short: '',
        // A week at 0 kg (body weight) is a session too: not the "no session" stub.
        value: w.value === null ? 0 : Math.max(w.value - base, 1e-6),
        tip: w.value === null ? [title, 'Sin sesiones'] : [title, `**${this.num(w.value)} kg** ${what}`],
      };
    });
  });

  /** The last week with a session: drawn with the brand gradient. */
  readonly strengthHighlight = computed(() => {
    const w = this.strengthWeeks();
    for (let i = w.length - 1; i >= 0; i--) if (w[i].value !== null) return i;
    return -1;
  });

  readonly strengthSummary = computed(() => {
    const values = this.strengthWeeks()
      .map((w) => w.value)
      .filter((v): v is number => v !== null);
    if (values.length === 0) return null;
    return { last: values[values.length - 1], diff: change(values)?.diff ?? null };
  });

  readonly strengthAria = computed(() => {
    const ex = this.currentExercise();
    return ex ? `${this.usesRm() ? 'Máximo estimado' : 'Peso máximo'} por semana de ${ex.exerciseName}` : '';
  });

  /** Sessions of the period, newest first, with their records (against every earlier session). */
  readonly strengthRows = computed<StrengthRow[]>(() => {
    const ex = this.currentExercise();
    if (!ex) return [];
    const s = this.start().getTime();
    let bestW = -Infinity;
    let bestRm = -Infinity;
    return [...ex.points]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((p, i) => {
        const prWeight = i > 0 && p.maxWeightKg > bestW;
        const rm = p.estimatedOneRepMaxKg ?? -Infinity;
        const prOneRm = i > 0 && p.estimatedOneRepMaxKg != null && rm > bestRm;
        bestW = Math.max(bestW, p.maxWeightKg);
        bestRm = Math.max(bestRm, rm);
        return { ...p, prWeight, prOneRm };
      })
      .filter((p) => toDate(p.date).getTime() >= s)
      .reverse();
  });

  // ── Before / after ──────────────────────────────────────────────────────

  /** First and last photo of the same pose (front first) taken on different days: in the period if it can be, else ever. */
  readonly beforeAfter = computed(() => {
    const pick = (list: ProgressPhoto[]) => {
      for (const pose of POSE_ORDER) {
        const same = list
          .filter((p) => p.pose === pose)
          .sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.id - b.id);
        if (same.length >= 2 && same[0].takenOn !== same[same.length - 1].takenOn) {
          return { before: same[0], after: same[same.length - 1] };
        }
      }
      return null;
    };
    const s = this.start().getTime();
    return pick(this.photos().filter((p) => toDate(p.takenOn).getTime() >= s)) ?? pick(this.photos());
  });

  readonly beforeAfterText = computed(() => {
    const ba = this.beforeAfter();
    if (!ba) return 'Sube dos fotos con la misma pose para compararlas';
    const after = ba.after.takenOn === this.isoToday() ? 'de hoy' : 'del ' + this.dayMonth(toDate(ba.after.takenOn));
    return `Compara tus fotos del ${this.dayMonth(toDate(ba.before.takenOn))} y ${after}`;
  });

  /** The photos page opens the comparison of the two (or the upload form when there is nothing to compare). */
  readonly beforeAfterQuery = computed(() => {
    const ba = this.beforeAfter();
    return ba ? { comparar: `${ba.before.id},${ba.after.id}` } : { subir: 1 };
  });

  constructor() {
    this.load();
    if (typeof matchMedia === 'function') {
      const mq = matchMedia('(min-width: 1100px)');
      this.wide.set(mq.matches);
      const on = (e: MediaQueryListEvent) => this.wide.set(e.matches);
      mq.addEventListener('change', on);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', on));
    }
  }

  load(): void {
    this.loading.set(true);
    forkJoin({
      reports: safe(this.reportService.findMine(), [] as WeeklyReport[]),
      strength: safe(this.logService.myProgress(), [] as ExerciseProgress[]),
      logs: safe(this.logService.findMine(), [] as WorkoutLog[]),
      photos: safe(this.photoService.findMine(), [] as ProgressPhoto[]),
    }).subscribe((res) => {
      this.reports.set(res.reports.data);
      this.strength.set(res.strength.data);
      this.logs.set(res.logs.data);
      this.photos.set(res.photos.data);
      this.partialError.set(res.reports.failed || res.strength.failed || res.logs.failed || res.photos.failed);
      this.loading.set(false);
    });
  }

  setPeriod(p: Period): void {
    this.period.set(p);
  }

  /** Arrow keys move along the period buttons (a radio group). */
  onPeriodKey(event: KeyboardEvent): void {
    const i = this.periods.indexOf(this.period());
    const next = { ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1, Home: 0, End: this.periods.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const p = this.periods[(next + this.periods.length) % this.periods.length];
    this.period.set(p);
    this.host.nativeElement.querySelector<HTMLElement>(`[data-period="${p}"]`)?.focus();
  }

  openPhotos(r: WeeklyReport, index: number): void {
    this.lbPhotos.set(r.photos);
    this.lbTitle.set('Seguimiento del ' + this.dayMonth(toDate(r.createdAt)));
    this.lbIndex.set(index);
  }

  /** A card of the loads panel: show that exercise in "Fuerza por ejercicio". */
  showExercise(name: string): void {
    this.selectedExercise.set(name);
    this.host.nativeElement.querySelector('#fuerza')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  onExercise(event: Event): void {
    this.selectedExercise.set((event.target as HTMLSelectElement).value);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  /** Latest non-null value of all the check-ins. */
  private latest(pick: (r: WeeklyReport) => number | null | undefined): number | null {
    const r = this.sortedReports();
    for (let i = r.length - 1; i >= 0; i--) {
      const v = pick(r[i]);
      if (v != null) return v;
    }
    return null;
  }

  /** Position of a date in the period (0 = its first Monday, 1 = now). */
  private at(iso: string): number {
    const s = this.start().getTime();
    return (toDate(iso).getTime() - s) / Math.max(1, this.now.getTime() - s);
  }

  private chartAria(name: string, pts: ChartPoint[], unit: string): string {
    const head = `${name}, ${this.periodLabel().toLowerCase()}`;
    if (pts.length === 0) return head + ': sin datos';
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (pts.length === 1) return `${head}: ${this.num(last.value as number)} ${unit} el ${last.label}`;
    return `${head}: de ${this.num(first.value as number)} ${unit} el ${first.label} a ${this.num(last.value as number)} ${unit} el ${last.label}`;
  }

  dayMonth(d: Date): string {
    return formatDate(d, 'd MMM', this.locale);
  }

  private isoToday(): string {
    return formatDate(this.now, 'yyyy-MM-dd', this.locale);
  }

  num(n: number): string {
    return formatNumber(n, this.locale, '1.0-1');
  }

  /** "−1,6", "+0,4" (real minus sign). */
  signed(n: number): string {
    return (n > 0 ? '+' : n < 0 ? '−' : '') + this.num(Math.abs(n));
  }
}
