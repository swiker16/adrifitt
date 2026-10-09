import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { LeadService } from '../../../core/services/lead.service';
import { NotifyService } from '../../../core/services/notify.service';
import { WorkoutCelebration } from '../../../core/services/workout-celebration.service';
import { apiErrorMessage, isoDate } from '../../../shared/utils/download';
import { ClientDashboard as ClientDashboardData } from '../../../shared/models/dashboard.model';
import { SUBSCRIPTION_STATUS_LABEL } from '../../../shared/models/subscription.model';
import { BILLING_PERIOD_SUFFIX } from '../../../shared/models/plan.model';
import { REPORT_MAX_PHOTOS, REPORT_MIN_PHOTOS } from '../../../shared/models/report.model';
import { ProgressPhoto } from '../../../shared/models/photo.model';
import { SecureImg } from '../../../shared/components/secure-img';
import { PhotoLightbox } from '../report/photo-lightbox';

const DAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
/** Circumference of the week ring (r = 25). */
const RING = 2 * Math.PI * 25;
/** How long the "workout saved" toast stays. */
const CELEBRATION_MS = 2500;

export interface WeekDot {
  date: string;
  trained: boolean;
  isToday: boolean;
  letter: string;
  /** "jueves 8: entrenado", for screen readers. */
  label: string;
}

/** Text under "3 de 4 entrenos": `pre`, the routine day in bold, `post`. */
export interface WeekMessage {
  pre: string;
  day: string | null;
  post: string;
}

export interface EmptyState {
  key: 'workout' | 'photos' | 'report';
  title: string;
  text: string;
  action: string;
  icon: string;
  link: string;
  query: Record<string, string> | null;
}

export interface MacroBar {
  key: 'protein' | 'carbs' | 'fat';
  label: string;
  grams: number;
  /** Share of the day's kcal (protein and carbs 4 kcal/g, fat 9). */
  pct: number;
}

export interface Confetti {
  x: number;
  y: number;
  rot: number;
  delay: number;
  tone: string;
}

/** Pieces around the toast (x in % of its width, y in px from its top). */
const CONFETTI: Confetti[] = [
  { x: -4, y: 4, rot: 20, delay: 0, tone: 'c-brand' },
  { x: 2, y: 40, rot: -30, delay: 0.12, tone: 'c-violet' },
  { x: -7, y: 26, rot: 60, delay: 0.2, tone: 'c-info' },
  { x: 14, y: -6, rot: -14, delay: 0.3, tone: 'c-warning' },
  { x: 97, y: 8, rot: 40, delay: 0.05, tone: 'c-success' },
  { x: 101, y: 42, rot: -12, delay: 0.16, tone: 'c-brand' },
  { x: 104, y: 70, rot: -50, delay: 0.26, tone: 'c-warning' },
  { x: 84, y: -8, rot: 24, delay: 0.34, tone: 'c-violet' },
  { x: 48, y: -10, rot: 70, delay: 0.22, tone: 'c-success' },
  { x: 30, y: 66, rot: -36, delay: 0.4, tone: 'c-info' },
];

@Component({
  selector: 'app-client-dashboard',
  imports: [RouterLink, DatePipe, DecimalPipe, MatIconModule, SecureImg, PhotoLightbox],
  templateUrl: './client-dashboard.html',
  styleUrl: './client-dashboard.scss',
})
export class ClientDashboard {
  private readonly auth = inject(AuthService);
  private readonly dashboardService = inject(DashboardService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly leadService = inject(LeadService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);

  /** The trainer sent the initial questionnaire and it is still unanswered. */
  readonly questionnairePending = signal(false);
  readonly openingQuestionnaire = signal(false);

  readonly statusLabel = SUBSCRIPTION_STATUS_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;
  readonly minPhotos = REPORT_MIN_PHOTOS;
  readonly maxPhotos = REPORT_MAX_PHOTOS;
  readonly ringLength = RING;
  readonly confetti = CONFETTI;

  readonly lbPhotos = signal<ProgressPhoto[]>([]);
  readonly lbIndex = signal<number | null>(null);
  readonly today = new Date();
  private readonly todayIso = isoDate(this.today);

  readonly data = signal<ClientDashboardData | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  /** Coming back from Registrar entreno with a new session: celebrate it once the week is loaded. */
  private celebrate = inject(WorkoutCelebration).consume();
  readonly toast = signal<{ title: string; detail: string } | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  readonly firstName = computed(
    () => this.data()?.profile?.firstName || this.auth.user()?.username || ''
  );

  readonly weightDiff = computed(() => {
    const d = this.data();
    if (d?.startWeight == null || d?.currentWeight == null) return null;
    return Math.round((d.currentWeight - d.startWeight) * 10) / 10;
  });

  /** Opens the pending questionnaire with a fresh link (the emailed one may have expired). */
  openQuestionnaire(): void {
    if (this.openingQuestionnaire()) return;
    this.openingQuestionnaire.set(true);
    this.leadService.myQuestionnaireLink().subscribe({
      next: (l) => {
        this.openingQuestionnaire.set(false);
        void this.router.navigateByUrl(l.path);
      },
      error: (err) => {
        this.openingQuestionnaire.set(false);
        this.notify.error(err, 'No se pudo abrir el cuestionario.');
      },
    });
  }

  // ── Tu semana ─────────────────────────────────────────────────────────────

  readonly weekDone = computed(() => this.data()?.workoutLogsThisWeek ?? 0);
  readonly weekTarget = computed(() => this.data()?.weeklyTarget ?? null);
  readonly weekPct = computed(() => {
    const target = this.weekTarget();
    return target ? Math.min(100, Math.round((this.weekDone() / target) * 100)) : 0;
  });
  readonly ringOffset = computed(() => RING * (1 - this.weekPct() / 100));

  readonly week = computed((): WeekDot[] =>
    (this.data()?.weekDays ?? []).map((d, i) => {
      const isToday = d.date === this.todayIso;
      const state = d.trained ? 'entrenado' : isToday ? 'hoy, sin entrenar' : d.date < this.todayIso ? 'sin entrenar' : 'por llegar';
      return {
        date: d.date,
        trained: d.trained,
        isToday,
        letter: DAY_LETTERS[i] ?? '',
        label: `${DAY_NAMES[i] ?? ''} ${Number(d.date.slice(8))}: ${state}`,
      };
    }),
  );

  readonly weekMessage = computed((): WeekMessage => {
    const d = this.data();
    const target = this.weekTarget();
    const done = this.weekDone();
    if (!d) return { pre: '', day: null, post: '' };
    if (!target) {
      return {
        pre: d.activeWorkoutName ? 'Tu rutina aún no tiene ejercicios.' : 'Tu entrenador aún no te ha asignado una rutina.',
        day: null,
        post: '',
      };
    }
    if (done >= target) return { pre: '¡Semana completada! Buen trabajo.', day: null, post: '' };
    const left = target - done;
    const next = d.remainingDays?.[0]?.dayName ?? null;
    if (!next) {
      return { pre: left === 1 ? 'Te queda 1 entreno para cerrarla' : `Te quedan ${left} entrenos para cerrarla`, day: null, post: '' };
    }
    if (done === 0) return { pre: 'Te toca ', day: next, post: ' para empezar' };
    if (left === 1) return { pre: 'Te queda ', day: next, post: ' para cerrarla' };
    return { pre: 'Toca ', day: next, post: ` · te quedan ${left}` };
  });

  // ── Próxima revisión ─────────────────────────────────────────────────────

  /** Days until the next review (negative = overdue). */
  readonly reviewInDays = computed(() => {
    const date = this.data()?.nextReviewDate;
    if (!date) return null;
    const target = new Date(date + (date.length === 10 ? 'T00:00:00' : ''));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    return Math.round((target.getTime() - today.getTime()) / 86400000);
  });

  readonly reviewTitle = computed(() => {
    const d = this.data();
    const days = this.reviewInDays();
    if (!d?.nextReviewDate || days === null) {
      return d?.totalReports ? 'Envía tu seguimiento' : 'Envía tu primer seguimiento';
    }
    if (days < 0) return days === -1 ? 'Revisión pendiente desde ayer' : `Revisión pendiente desde hace ${-days} días`;
    if (days === 0) return 'Tu revisión es hoy';
    if (days === 1) return 'Próxima revisión mañana';
    const date = new Date(d.nextReviewDate + 'T00:00:00');
    if (days < 7) return `Próxima revisión el ${DAY_NAMES[(date.getDay() + 6) % 7]}`;
    return `Próxima revisión el ${date.getDate()} de ${date.toLocaleDateString('es-ES', { month: 'long' })}`;
  });

  // ── Estados vacíos ───────────────────────────────────────────────────────

  readonly emptyStates = computed((): EmptyState[] => {
    const d = this.data();
    if (!d) return [];
    const out: EmptyState[] = [];
    if (d.totalWorkoutLogs === 0 && d.activeWorkoutName) {
      out.push({
        key: 'workout',
        title: 'Aún no has registrado ningún entreno',
        text: 'Apunta tus series y tus pesos: aquí verás tu semana y cómo progresas.',
        action: 'Registrar entreno',
        icon: 'add',
        link: '/client/workout-log',
        query: null,
      });
    }
    if (d.totalPhotos === 0) {
      out.push({
        key: 'photos',
        title: 'Aún no tienes fotos de progreso',
        text: 'Sube la primera y en unas semanas verás el antes y después.',
        action: 'Subir foto',
        icon: 'photo_camera',
        link: '/client/photos',
        query: { subir: '1' },
      });
    }
    if (d.totalReports === 0) {
      out.push({
        key: 'report',
        title: 'Aún no has enviado ningún seguimiento',
        text: `${REPORT_MIN_PHOTOS}-${REPORT_MAX_PHOTOS} fotos y tu peso: tu entrenador lo revisa y ajusta tu plan.`,
        action: 'Enviar seguimiento',
        icon: 'add_a_photo',
        link: '/client/report',
        query: null,
      });
    }
    return out;
  });

  /** Progress figures that are not zero (the zeros are the empty states above). */
  readonly hasStats = computed(() => {
    const d = this.data();
    return !!d && (d.totalWorkoutLogs > 0 || d.currentWeight != null || d.totalPhotos > 0 || d.totalReports > 0);
  });

  // ── Dieta de hoy ─────────────────────────────────────────────────────────

  readonly macroBars = computed((): MacroBar[] | null => {
    const t = this.data()?.dietToday;
    if (!t) return null;
    const p = t.protein ?? 0;
    const c = t.carbs ?? 0;
    const f = t.fat ?? 0;
    const kcal = p * 4 + c * 4 + f * 9;
    if (kcal <= 0) return null;
    const pct = (k: number) => Math.round((k / kcal) * 100);
    return [
      { key: 'protein', label: 'Proteína', grams: p, pct: pct(p * 4) },
      { key: 'carbs', label: 'Carbos', grams: c, pct: pct(c * 4) },
      { key: 'fat', label: 'Grasas', grams: f, pct: pct(f * 9) },
    ];
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.toastTimer) clearTimeout(this.toastTimer);
    });
    this.load();
    this.leadService.myQuestionnairePending().subscribe({ next: (r) => this.questionnairePending.set(r.pending), error: () => {} });
  }

  openPhotos(photos: ProgressPhoto[], index: number): void {
    this.lbPhotos.set(photos);
    this.lbIndex.set(index);
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.dashboardService.getClientDashboard().subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
        this.showCelebration();
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'No se pudo cargar tu panel.'));
        this.loading.set(false);
        this.showCelebration();
      },
    });
  }

  dismissToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = null;
    this.toast.set(null);
  }

  /** "¡Entreno guardado! 3 de 4 esta semana", once, for 2.5 s. */
  private showCelebration(): void {
    if (!this.celebrate) return;
    this.celebrate = false;
    const d = this.data();
    const done = this.weekDone();
    const target = this.weekTarget();
    let title = '¡Entreno guardado!';
    let detail = '';
    if (d && target) {
      if (done >= target) {
        title = '¡Semana completada!';
        detail = `${done} de ${target} entrenos`;
      } else {
        detail = `${done} de ${target} esta semana`;
      }
    } else if (d) {
      detail = `${done} ${done === 1 ? 'entreno' : 'entrenos'} esta semana`;
    }
    this.toast.set({ title, detail });
    this.toastTimer = setTimeout(() => this.dismissToast(), CELEBRATION_MS);
  }
}
