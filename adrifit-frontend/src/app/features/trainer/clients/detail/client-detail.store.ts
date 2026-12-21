import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ClientService } from '../../../../core/services/client.service';
import { ReportService } from '../../../../core/services/report.service';
import { PlanService } from '../../../../core/services/plan.service';
import { SubscriptionService } from '../../../../core/services/subscription.service';
import { WorkoutService } from '../../../../core/services/workout.service';
import { DietService } from '../../../../core/services/diet.service';
import { AnalysisService } from '../../../../core/services/analysis.service';
import { NotifyService } from '../../../../core/services/notify.service';
import { PaymentService } from '../../../../core/services/payment.service';
import { WorkoutLogService } from '../../../../core/services/workout-log.service';
import { PhotoService } from '../../../../core/services/photo.service';
import { LeadService } from '../../../../core/services/lead.service';
import { DashboardService } from '../../../../core/services/dashboard.service';
import { TaskService } from '../../../../core/services/task.service';
import { Client } from '../../../../shared/models/client.model';
import { WeeklyReport } from '../../../../shared/models/report.model';
import { BILLING_PERIOD_LABEL, BILLING_PERIOD_SUFFIX, BillingPeriod, Plan } from '../../../../shared/models/plan.model';
import { SUBSCRIPTION_STATUS_LABEL, Subscription, SubscriptionStatus } from '../../../../shared/models/subscription.model';
import { ClientWorkout, Workout } from '../../../../shared/models/workout.model';
import { ClientDiet, DietSummary } from '../../../../shared/models/diet.model';
import { ClientAnalysis } from '../../../../shared/models/analysis.model';
import { Payment } from '../../../../shared/models/payment.model';
import { ExerciseProgress, SetValue, WorkoutLog } from '../../../../shared/models/workout-log.model';
import { ProgressPhoto } from '../../../../shared/models/photo.model';
import { AtRiskClient, ReportWithoutFeedback } from '../../../../shared/models/dashboard.model';
import { ReviewScheduleItem } from '../../../../shared/models/task.model';
import { ClientQuestionnaireStatus, QuestionnaireView as QuestionnaireData } from '../../../../shared/models/lead.model';
import { ChartPoint } from '../../../../shared/components/line-chart';
import { saveBlob } from '../../../../shared/utils/download';
import { drafts } from '../../../../shared/utils/drafts';
import { measureDeltas, weightDeltas } from '../../../client/report/report-utils';
import { avatarTone, fullName, initials, riskReason, Tone } from '../../dashboard/today-inbox';
import { Adherence, adherence, ageOn, ascending, dayOf } from './client-file.utils';
import { RoutineDay, routineProgress } from './routine-progress';

/** The 6 tabs of the file (mockup 06 + «Entrenos»). */
export type DetailTab = 'resumen' | 'plan' | 'entrenos' | 'progreso' | 'pagos' | 'notas';
/** The two parts of "Progreso": the check-ins (review and history) and the blood tests. */
export type ProgressSection = 'seguimiento' | 'analiticas';
export const TABS: DetailTab[] = ['resumen', 'plan', 'entrenos', 'progreso', 'pagos', 'notas'];

/** Views under the check-in review of "Progreso". */
export type ProgressView = 'evolucion' | 'seguimientos' | 'fotos';
/** Views of the "Entrenos" tab: by routine day, loads, one exercise's progression, every session. */
export type TrainingView = 'rutina' | 'cargas' | 'progresion' | 'sesiones';

/** Part of a tab to scroll to when it opens (links of the old tabs, header buttons). */
export type DetailSection = 'rutina' | 'dieta' | 'entrenos' | 'revision' | 'progreso-mas' | 'suscripcion' | 'pagos' | 'notas' | 'cuestionario';

/**
 * ?tab= of the links: the 6 tabs and the 12 of before (links from "Hoy", other pages and bookmarks),
 * each to its tab and the part of it where that content is now.
 */
const LINKS: Record<string, { tab: DetailTab; section?: DetailSection; progress?: ProgressView; training?: TrainingView; part?: ProgressSection }> = {
  resumen: { tab: 'resumen' },
  plan: { tab: 'plan' },
  rutinas: { tab: 'plan', section: 'rutina' },
  dietas: { tab: 'plan', section: 'dieta' },
  entrenos: { tab: 'entrenos', training: 'rutina' },
  sesiones: { tab: 'entrenos', training: 'sesiones' },
  cargas: { tab: 'entrenos', training: 'cargas' },
  progreso: { tab: 'progreso' },
  reportes: { tab: 'progreso', section: 'progreso-mas', progress: 'seguimientos' },
  seguimientos: { tab: 'progreso', section: 'progreso-mas', progress: 'seguimientos' },
  fotos: { tab: 'progreso', section: 'progreso-mas', progress: 'fotos' },
  analiticas: { tab: 'progreso', part: 'analiticas' },
  pagos: { tab: 'pagos', section: 'pagos' },
  suscripciones: { tab: 'pagos', section: 'suscripcion' },
  notas: { tab: 'notas' },
  cuestionario: { tab: 'notas', section: 'cuestionario' },
};

export interface ClientStatus {
  label: string;
  tone: Tone | 'muted';
  /** Why (title of the pill and screen readers). */
  why: string;
}

/**
 * State of the client's file (trainer): what the server gives about the client and what each tab is
 * doing. One per client shown (provided by the container), shared by the header and the tabs, so
 * switching tabs keeps what was being written.
 */
@Injectable()
export class ClientDetailStore {
  private readonly clientService = inject(ClientService);
  private readonly leadService = inject(LeadService);
  private readonly reportService = inject(ReportService);
  private readonly planService = inject(PlanService);
  private readonly subscriptionService = inject(SubscriptionService);
  private readonly workoutService = inject(WorkoutService);
  private readonly dietService = inject(DietService);
  private readonly analysisService = inject(AnalysisService);
  private readonly notify = inject(NotifyService);
  private readonly paymentService = inject(PaymentService);
  private readonly workoutLogService = inject(WorkoutLogService);
  private readonly photoService = inject(PhotoService);
  private readonly dashboardService = inject(DashboardService);
  private readonly taskService = inject(TaskService);
  private readonly router = inject(Router);

  readonly subStatusLabel = SUBSCRIPTION_STATUS_LABEL;
  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;

  /** Id of the client shown (route param). */
  readonly clientId = signal(0);
  /** "Today" of the page (dates of the header). */
  readonly today = new Date();

  /** Initial questionnaire (clients that came through a request). */
  readonly questionnaire = signal<QuestionnaireData | null>(null);
  /** Where that questionnaire is: not sent, waiting for the answers, answered. */
  readonly questionnaireStatus = signal<ClientQuestionnaireStatus | null>(null);
  readonly client = signal<Client | null>(null);
  /** Newest first. */
  readonly reports = signal<WeeklyReport[]>([]);
  readonly reportsLoaded = signal(false);
  /** Change of every body measurement vs the previous check-in. */
  readonly mDeltas = computed(() => measureDeltas(this.reports()));
  /** Weight change of every check-in vs the previous one. */
  readonly wDeltas = computed(() => weightDeltas(this.reports()));
  readonly loading = signal(true);
  readonly error = signal(false);

  readonly activeTab = signal<DetailTab>('resumen');
  /** Part of the tab to scroll to once it is shown (then back to null). */
  readonly focusSection = signal<DetailSection | null>(null);
  readonly progressView = signal<ProgressView>('evolucion');
  readonly progressSection = signal<ProgressSection>('seguimiento');
  readonly trainingView = signal<TrainingView>('rutina');

  // ── From the trainer's panel: the next check-in to review and the client's risk ──
  readonly pendingFeedback = signal<ReportWithoutFeedback[]>([]);
  readonly risk = signal<AtRiskClient | null>(null);
  readonly schedule = signal<ReviewScheduleItem | null>(null);

  // ── Plan and subscription ──
  readonly plans = signal<Plan[]>([]);
  /** Current subscription (active or paused). */
  readonly subscription = signal<Subscription | null>(null);
  readonly subscriptionHistory = signal<Subscription[]>([]);
  readonly selectedPlanId = signal<number | null>(null);
  readonly savingPlan = signal(false);
  readonly updatingStatus = signal(false);
  readonly showAssignPlan = signal(false);
  // Change plan modal (plan + billing period + optional special price)
  readonly assignPeriod = signal<BillingPeriod>('MONTHLY');
  readonly assignSpecial = signal(false);
  readonly assignCustomPrice = signal<number | null>(null);
  readonly assignNote = signal('');
  readonly assignSubmitted = signal(false);
  // Special price modal (updatePricing)
  readonly pricingOpen = signal(false);
  readonly pricingPrice = signal<number | null>(null);
  readonly pricingNote = signal('');
  readonly savingPricing = signal(false);

  // ── Check-in photos lightbox ──
  readonly lightbox = signal<{ photos: ProgressPhoto[]; index: number; date: string } | null>(null);

  // ── Routine ──
  readonly workouts = signal<Workout[]>([]);
  readonly clientWorkout = signal<ClientWorkout | null>(null);
  readonly workoutHistory = signal<ClientWorkout[]>([]);
  readonly selectedWorkoutId = signal<number | null>(null);
  readonly savingWorkout = signal(false);
  readonly workoutMessage = signal<string | null>(null);
  readonly showAssignWorkout = signal(false);

  // ── Diet ──
  readonly diets = signal<DietSummary[]>([]);
  readonly clientDiet = signal<ClientDiet | null>(null);
  readonly dietHistory = signal<ClientDiet[]>([]);
  readonly selectedDietId = signal<number | null>(null);
  readonly savingDiet = signal(false);
  readonly dietMessage = signal<string | null>(null);
  readonly showAssignDiet = signal(false);

  // ── Blood tests ──
  readonly clientAnalyses = signal<ClientAnalysis[]>([]);
  readonly analysesLoading = signal(false);
  readonly analysesError = signal(false);
  /** Blood tests still to review (badge of the tab). */
  readonly pendingAnalyses = computed(() => this.clientAnalyses().filter((a) => a.status !== 'REVIEWED').length);

  // ── Notes ──
  readonly notes = signal<string>('');
  readonly notesSaved = signal(false);
  readonly savingNotes = signal(false);

  // ── Payments ──
  readonly payments = signal<Payment[]>([]);
  readonly paymentsLoading = signal(false);
  readonly paymentsError = signal(false);
  readonly paymentBusyId = signal<number | null>(null);
  readonly pendingPaymentsCount = computed(() => this.payments().filter((p) => p.status === 'PENDING').length);
  readonly overduePayments = computed(() => this.payments().filter((p) => p.status === 'PENDING' && p.overdue));

  // ── Workout logs ──
  readonly workoutLogs = signal<WorkoutLog[]>([]);
  readonly logsLoading = signal(false);
  readonly logsError = signal(false);
  readonly expandedLogId = signal<number | null>(null);
  readonly exerciseProgress = signal<ExerciseProgress[]>([]);
  readonly selectedExercise = signal<string | null>(null);
  readonly selectedProgress = computed(
    () => this.exerciseProgress().find((e) => e.exerciseName === this.selectedExercise()) ?? null,
  );
  readonly maxWeightPoints = computed<ChartPoint[]>(() =>
    (this.selectedProgress()?.points ?? []).map((p) => ({ label: this.shortDate(p.date), value: p.maxWeightKg })),
  );
  readonly oneRmPoints = computed<ChartPoint[]>(() =>
    (this.selectedProgress()?.points ?? []).map((p) => ({ label: this.shortDate(p.date), value: p.estimatedOneRepMaxKg })),
  );

  /**
   * Last session of every exercise the client logs: the sets (kg × reps @RIR), how many sessions,
   * the change of the top weight vs the previous session and the best weight so far.
   */
  readonly exerciseLoads = computed(() => {
    const logs = [...this.workoutLogs()].sort((a, b) => b.performedOn.localeCompare(a.performedOn) || b.id - a.id);
    const byExercise = new Map<string, { name: string; sessions: { date: string; sets: SetValue[] }[] }>();
    for (const log of logs) {
      for (const ex of log.exercises) {
        if (!ex.sets.length) continue;
        const key = ex.exerciseName.trim().toLowerCase();
        if (!byExercise.has(key)) byExercise.set(key, { name: ex.exerciseName, sessions: [] });
        byExercise.get(key)!.sessions.push({ date: log.performedOn, sets: [...ex.sets].sort((a, b) => a.setNumber - b.setNumber) });
      }
    }
    const top = (sets: SetValue[]) => Math.max(...sets.map((s) => s.weightKg));
    return [...byExercise.values()].map((e) => {
      const [last, prev] = e.sessions;
      return {
        name: e.name,
        date: last.date,
        sets: last.sets,
        sessions: e.sessions.length,
        delta: prev ? Math.round((top(last.sets) - top(prev.sets)) * 10) / 10 : null,
        best: Math.max(...e.sessions.map((s) => top(s.sets))),
      };
    });
  });

  /** Routine shown in "Entrenos › Por rutina" (null = the active one, else the last one logged). */
  readonly routineId = signal<number | null>(null);
  /** Day of that routine shown (null = the one logged last). */
  readonly routineDayNumber = signal<number | null>(null);
  /** Routines of the client that have logged workouts, the active one first, then newest. */
  readonly routineOptions = computed(() => {
    const logged = new Set(this.workoutLogs().map((l) => l.workoutId));
    return [...this.workoutHistory()]
      .filter((cw) => cw.active || logged.has(cw.workout.id))
      .sort((a, b) => Number(b.active) - Number(a.active) || b.assignedAt.localeCompare(a.assignedAt))
      .filter((cw, i, all) => all.findIndex((x) => x.workout.id === cw.workout.id) === i);
  });
  readonly routineShown = computed(() => {
    const options = this.routineOptions();
    return options.find((cw) => cw.workout.id === this.routineId()) ?? options[0] ?? null;
  });
  readonly routineDays = computed(() => {
    const cw = this.routineShown();
    return cw ? routineProgress(cw.workout, this.workoutLogs()) : [];
  });
  readonly routineDay = computed<RoutineDay | null>(() => {
    const days = this.routineDays();
    const chosen = days.find((d) => d.dayNumber === this.routineDayNumber());
    if (chosen) return chosen;
    const last = [...days].filter((d) => d.lastOn).sort((a, b) => b.lastOn!.localeCompare(a.lastOn!))[0];
    return last ?? days[0] ?? null;
  });
  /** Logged workouts of other routines (said under "Por rutina"). */
  readonly otherRoutineLogs = computed(() => {
    const id = this.routineShown()?.workout.id;
    return this.workoutLogs().filter((l) => l.workoutId !== id).length;
  });

  // ── Progress photos ──
  readonly photos = signal<ProgressPhoto[]>([]);
  readonly photosLoading = signal(false);
  readonly photosError = signal(false);
  readonly viewingPhoto = signal<ProgressPhoto | null>(null);
  readonly commentDrafts = signal<Record<number, string>>({});
  readonly savingCommentId = signal<number | null>(null);

  // ── Check-in review (Progreso) ──
  /** Check-in chosen by the trainer (null = the one waiting for feedback, or the latest). */
  readonly reviewId = signal<number | null>(null);
  /** Photo shown of the check-in under review. */
  readonly photoIndex = signal(0);
  /** Feedback being written, per check-in (same drafts as "Seguimientos"). */
  readonly feedbackDrafts = signal<Record<number, string>>(drafts.load<Record<number, string>>('report-feedback')?.value ?? {});
  readonly draftSavedAt = signal<number | null>(null);
  /** Reviewed check-ins whose feedback is being changed. */
  readonly editingFeedback = signal<Set<number>>(new Set());
  readonly sendingFeedback = signal(false);
  readonly feedbackError = signal<string | null>(null);

  // ── Check-ins ──
  readonly reportsAsc = computed(() => ascending(this.reports()));
  /** Check-ins still without feedback ("1 nuevo" on the tab). */
  readonly newReports = computed(() => this.reports().filter((r) => !r.coachFeedback?.trim()).length);
  readonly reviewReport = computed<WeeklyReport | null>(() => {
    const list = this.reports();
    const chosen = this.reviewId();
    if (chosen !== null) {
      const found = list.find((r) => r.id === chosen);
      if (found) return found;
    }
    return list.find((r) => !r.coachFeedback?.trim()) ?? list[0] ?? null;
  });
  /** Number of each check-in of the client (1 = first). */
  readonly reportNumber = computed(() => new Map(this.reportsAsc().map((r, i) => [r.id, i + 1])));

  /** Old check-ins may carry these metrics; show them only when some report has them. */
  readonly hasMetric = computed(() => {
    const r = this.reports();
    const any = (f: (x: WeeklyReport) => unknown) => r.some((x) => x && f(x) !== null && f(x) !== undefined);
    return {
      waist: any((x) => x.waist),
      bodyFat: any((x) => x.bodyFat),
      energy: any((x) => x.energyLevel),
      diet: any((x) => x.dietAdherence),
      training: any((x) => x.trainingAdherence),
    };
  });

  readonly latestReport = computed(() => this.reports()[0] ?? null);
  readonly firstReport = computed(() => this.reports().length > 0 ? this.reports()[this.reports().length - 1] : null);

  readonly weightDelta = computed(() => {
    const l = this.latestReport(), f = this.firstReport();
    if (!l || !f || l === f) return null;
    return Math.round((l.weight - f.weight) * 10) / 10;
  });

  readonly progressChartData = computed(() => {
    return this.reportsAsc().map(r => ({
      date: r.createdAt,
      weight: r.weight,
      waist: r.waist ?? null,
      bodyFat: r.bodyFat ?? null,
      energyLevel: r.energyLevel ?? null,
      dietAdherence: r.dietAdherence ?? null,
      trainingAdherence: r.trainingAdherence ?? null,
      hasFeedback: !!r.coachFeedback,
      photoCount: r.photos?.length ?? 0,
    }));
  });

  readonly weightPoints = computed<ChartPoint[]>(() =>
    this.progressChartData().map((r) => ({ label: this.shortDate(r.date), value: r.weight })),
  );
  readonly waistPoints = computed<ChartPoint[]>(() =>
    this.progressChartData().map((r) => ({ label: this.shortDate(r.date), value: r.waist })),
  );
  readonly bodyFatPoints = computed<ChartPoint[]>(() =>
    this.progressChartData().map((r) => ({ label: this.shortDate(r.date), value: r.bodyFat })),
  );

  // ── Header ──
  readonly name = computed(() => {
    const c = this.client();
    return c ? fullName(c.firstName, c.lastName) : '';
  });
  readonly initials = computed(() => {
    const c = this.client();
    return c ? initials(c.firstName, c.lastName) : '';
  });
  readonly tone = computed(() => avatarTone(this.client()?.id ?? null, this.name()));
  readonly age = computed(() => ageOn(this.client()?.birthDate, this.today));

  /** "Al día", "Pago pendiente", "En riesgo" (from the panel's risk list and the client's payments). */
  readonly status = computed<ClientStatus>(() => {
    const sub = this.subscription();
    const risk = this.risk();
    const overdue = this.overduePayments().length;
    if (!sub) return { label: 'Sin plan', tone: 'muted', why: 'No tiene un plan activo.' };
    if (sub.status === 'PAUSED') return { label: 'Pausado', tone: 'muted', why: 'Su suscripción está pausada.' };
    if (risk?.level === 'HIGH') return { label: 'En riesgo', tone: 'danger', why: riskReason(risk) };
    if (overdue) {
      return { label: 'Pago pendiente', tone: 'warning', why: overdue === 1 ? 'Tiene un cobro vencido.' : `Tiene ${overdue} cobros vencidos.` };
    }
    if (risk) return { label: 'En riesgo', tone: 'warning', why: riskReason(risk) };
    return { label: 'Al día', tone: 'success', why: 'Entrena, envía sus seguimientos y está al día con los pagos.' };
  });

  /** Weeks (or check-in periods) with a check-in since the client started. */
  readonly adherence = computed<Adherence | null>(() => {
    if (!this.reportsLoaded()) return null;
    const c = this.client();
    const history = this.subscriptionHistory();
    const starts = history.map((h) => h.startDate).filter(Boolean).sort();
    const start = starts[0] ?? (c ? dayOf(c.createdAt) : null);
    if (!start) return null;
    const freq = this.subscription()?.plan?.reviewFrequencyDays ?? this.schedule()?.frequencyDays ?? 7;
    return adherence(this.reports().map((r) => dayOf(r.createdAt)), start, freq, this.today);
  });

  /** The client that sent the oldest check-in still without feedback (other than this one). */
  readonly nextPending = computed(() => {
    const id = this.clientId();
    return [...this.pendingFeedback()]
      .filter((r) => r.clientId !== id)
      .sort((a, b) => a.reportDate.localeCompare(b.reportDate))[0] ?? null;
  });

  // ── Loading ───────────────────────────────────────────────────────────

  /**
   * ?tab= opens a tab: the 6 of the file or the 12 of before (see LINKS). ?asignar=rutina opens the
   * routine picker in "Plan".
   */
  openTabFromLink(tab: string | undefined, asignar: string | undefined): void {
    const link = LINKS[(tab ?? '').toLowerCase()];
    if (link) {
      this.activeTab.set(link.tab);
      if (link.tab === 'progreso') this.progressSection.set(link.part ?? 'seguimiento');
      if (link.progress) this.progressView.set(link.progress);
      if (link.training) this.trainingView.set(link.training);
      this.focusSection.set(link.section ?? null);
    }
    if (asignar === 'rutina') {
      this.activeTab.set('plan');
      this.showAssignWorkout.set(true);
      this.focusSection.set('rutina');
    }
  }

  load(clientId: number): void {
    this.clientId.set(clientId);
    this.loading.set(true);
    this.loadQuestionnaire(clientId);
    this.clientService.findById(clientId).subscribe({
      next: (c) => {
        this.client.set(c);
        this.notes.set(c.notes ?? '');
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
    this.loadReports();
    this.planService.findAll(true).subscribe({
      next: (p) => this.plans.set(p),
      error: () => this.plans.set([]),
    });
    this.workoutService.findAll().subscribe({
      next: (w) => this.workouts.set(w),
      error: () => this.workouts.set([]),
    });
    this.loadSubscription();
    this.loadClientWorkout();
    this.loadClientDiet();
    this.loadClientAnalyses();
    this.loadPayments();
    this.loadWorkoutLogs();
    this.loadPhotos();
    this.loadPanel();
    this.dietService.findAll().subscribe({
      next: (d) => this.diets.set(d.filter(x => x.active)),
      error: () => this.diets.set([]),
    });
  }

  loadReports(): void {
    this.reportService.findByClient(this.clientId()).subscribe({
      next: (r) => {
        this.reports.set([...r].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id));
        this.reportsLoaded.set(true);
      },
      error: () => { this.reports.set([]); this.reportsLoaded.set(true); },
    });
  }

  /**
   * What the trainer's panel knows about the client: whether it is at risk, its next review and the
   * check-ins of other clients waiting for feedback ("Enviar y siguiente"). Without them the file still
   * works (status from its payments, no next client).
   */
  loadPanel(): void {
    const id = this.clientId();
    this.dashboardService.getTrainerDashboard().subscribe({
      next: (d) => {
        this.pendingFeedback.set(d.reportsWithoutFeedback ?? []);
        this.risk.set((d.atRiskClients ?? []).find((c) => c.clientId === id) ?? null);
      },
      error: () => this.pendingFeedback.set([]),
    });
    this.taskService.reviewSchedule().subscribe({
      next: (list) => this.schedule.set(list.find((s) => s.clientId === id) ?? null),
      error: () => this.schedule.set(null),
    });
  }

  /** Current diet = the active one of its history (asking for the active one gave a 404 without diet). */
  loadClientDiet(): void {
    this.dietService.getHistoryForClient(this.clientId()).subscribe({
      next: (h) => {
        this.dietHistory.set(h);
        const current = h.find((d) => d.active) ?? null;
        this.clientDiet.set(current);
        if (current) this.selectedDietId.set(current.dietId);
      },
      error: () => { this.dietHistory.set([]); this.clientDiet.set(null); },
    });
  }

  loadClientAnalyses(): void {
    this.analysesLoading.set(true);
    this.analysesError.set(false);
    this.analysisService.getForClient(this.clientId()).subscribe({
      next: (list) => { this.clientAnalyses.set(list); this.analysesLoading.set(false); },
      error: () => { this.analysesLoading.set(false); this.analysesError.set(true); },
    });
  }

  /** Current routine = the active one of its history. */
  loadClientWorkout(): void {
    this.workoutService.getHistoryForClient(this.clientId()).subscribe({
      next: (h) => {
        this.workoutHistory.set(h);
        const current = h.find((w) => w.active) ?? null;
        this.clientWorkout.set(current);
        if (current) this.selectedWorkoutId.set(current.workout.id);
      },
      error: () => { this.workoutHistory.set([]); this.clientWorkout.set(null); },
    });
  }

  /** Current subscription = the active one of its history (active or paused). */
  loadSubscription(): void {
    this.subscriptionService.getHistory(this.clientId()).subscribe({
      next: (h) => {
        this.subscriptionHistory.set(h);
        const current = h.find((s) => s.active) ?? null;
        this.subscription.set(current);
        if (current) this.selectedPlanId.set(current.planId);
      },
      error: () => { this.subscriptionHistory.set([]); this.subscription.set(null); },
    });
  }

  loadPayments(): void {
    this.paymentsLoading.set(true);
    this.paymentsError.set(false);
    this.paymentService.findForClient(this.clientId()).subscribe({
      next: (p) => {
        this.payments.set(p);
        this.paymentsLoading.set(false);
      },
      error: () => {
        this.paymentsError.set(true);
        this.paymentsLoading.set(false);
      },
    });
  }

  loadWorkoutLogs(): void {
    const clientId = this.clientId();
    this.logsLoading.set(true);
    this.logsError.set(false);
    this.workoutLogService.findForClient(clientId).subscribe({
      next: (logs) => {
        this.workoutLogs.set(logs);
        this.logsLoading.set(false);
      },
      error: () => {
        this.logsError.set(true);
        this.logsLoading.set(false);
      },
    });
    this.workoutLogService.progressForClient(clientId).subscribe({
      next: (prog) => {
        const sorted = [...prog].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName));
        this.exerciseProgress.set(sorted);
        if (!this.selectedExercise() && sorted.length > 0) {
          const best = [...sorted].sort((a, b) => b.points.length - a.points.length)[0];
          this.selectedExercise.set(best.exerciseName);
        }
      },
      error: () => this.exerciseProgress.set([]),
    });
  }

  loadPhotos(): void {
    this.photosLoading.set(true);
    this.photosError.set(false);
    this.photoService.findForClient(this.clientId()).subscribe({
      next: (list) => {
        this.photos.set(list);
        const commentDrafts: Record<number, string> = {};
        for (const p of list) commentDrafts[p.id] = p.trainerComment ?? '';
        this.commentDrafts.set(commentDrafts);
        this.photosLoading.set(false);
      },
      error: () => {
        this.photosError.set(true);
        this.photosLoading.set(false);
      },
    });
  }

  // ── Actions shared by several tabs and the header ─────────────────────

  /** Opens a tab and, once shown, scrolls to one of its parts. */
  /** The initial questionnaire and its status (again after sending it). */
  loadQuestionnaire(clientId: number): void {
    this.leadService.questionnaireOfClient(clientId).subscribe({
      next: (q) => this.questionnaire.set(q),
      error: (err) => this.notify.error(err, 'No se pudo cargar el cuestionario inicial del cliente.'),
    });
    this.leadService.clientQuestionnaireStatus(clientId).subscribe({
      next: (st) => this.questionnaireStatus.set(st),
      error: () => this.questionnaireStatus.set(null),
    });
  }

  go(tab: DetailTab, section: DetailSection | null = null): void {
    // A part of the check-ins (review, history): "Seguimiento" of Progreso.
    if (tab === 'progreso' && section) this.progressSection.set('seguimiento');
    this.activeTab.set(tab);
    this.focusSection.set(section);
  }

  openAssignPlan(): void {
    const sub = this.subscription();
    this.selectedPlanId.set(sub?.planId ?? null);
    this.assignPeriod.set(sub?.billingPeriod ?? 'MONTHLY');
    this.assignSpecial.set(false);
    this.assignCustomPrice.set(null);
    this.assignNote.set('');
    this.assignSubmitted.set(false);
    this.showAssignPlan.set(true);
  }

  exportPdf(): void {
    const cw = this.clientWorkout();
    if (!cw) return;
    this.workoutService.downloadPdf(cw.workout.id, this.clientId()).subscribe({
      next: (blob) => saveBlob(blob, `rutina-${cw.workout.name.replace(/\s+/g, '-').toLowerCase()}.pdf`),
      error: (err) => this.notify.error(err, 'No se pudo generar el PDF de la rutina.'),
    });
  }

  openLightbox(r: WeeklyReport, index: number): void {
    if (!r.photos?.length) return;
    this.lightbox.set({ photos: r.photos, index, date: r.createdAt });
  }

  openPhotos(photos: ProgressPhoto[], index: number, date: string): void {
    if (!photos.length) return;
    this.lightbox.set({ photos, index, date });
  }

  moveLightbox(delta: number): void {
    const lb = this.lightbox();
    if (!lb) return;
    const n = lb.photos.length;
    this.lightbox.set({ ...lb, index: (lb.index + delta + n) % n });
  }

  /** A card of the loads panel (or an exercise of the routine): open that exercise's charts. */
  showExercise(name: string): void {
    const found = this.exerciseProgress().find((e) => e.exerciseName.trim().toLowerCase() === name.trim().toLowerCase());
    this.selectedExercise.set(found?.exerciseName ?? name);
    this.trainingView.set('progresion');
    this.go('entrenos', 'entrenos');
  }

  /** A logged workout (recent activity of "Resumen"): open it in "Entrenos › Sesiones". */
  openLog(id: number): void {
    this.trainingView.set('sesiones');
    this.expandedLogId.set(id);
    this.go('entrenos', 'entrenos');
  }

  /** Review another check-in (list of check-ins → review at the top of "Progreso"). */
  review(r: WeeklyReport): void {
    this.reviewId.set(r.id);
    this.photoIndex.set(0);
    this.feedbackError.set(null);
    this.go('progreso', 'revision');
  }

  // ── Feedback ──────────────────────────────────────────────────────────

  draftOf(r: WeeklyReport): string {
    return this.feedbackDrafts()[r.id] ?? r.coachFeedback ?? '';
  }

  setDraft(id: number, text: string): void {
    this.feedbackDrafts.update((d) => ({ ...d, [id]: text }));
    if (this.feedbackError()) this.feedbackError.set(null);
  }

  /** Keeps the drafts on this device (also those of the "Seguimientos" page). */
  saveDrafts(): boolean {
    const d = this.feedbackDrafts();
    let ok = true;
    if (Object.keys(d).length) ok = drafts.save('report-feedback', d);
    else drafts.clear('report-feedback');
    this.draftSavedAt.set(ok && Object.keys(d).length ? Date.now() : null);
    return ok;
  }

  dropDraft(id: number): void {
    this.feedbackDrafts.update((d) => {
      const n = { ...d };
      delete n[id];
      return n;
    });
    this.saveDrafts();
    this.draftSavedAt.set(null);
  }

  /**
   * "Enviar y siguiente": sends the feedback (PATCH /api/reports/{id}/feedback) and opens the file of the
   * next client with a check-in waiting for feedback (fresh list from the panel). Without one, it stays.
   */
  sendFeedback(r: WeeklyReport, goNext: boolean): void {
    const text = this.draftOf(r).trim();
    if (!text) {
      this.feedbackError.set('Escribe el feedback antes de enviarlo.');
      return;
    }
    if (this.sendingFeedback()) return;
    this.sendingFeedback.set(true);
    this.feedbackError.set(null);
    this.reportService.setFeedback(r.id, { coachFeedback: text }).subscribe({
      next: (updated) => {
        this.reports.update((list) => list.map((x) => (x.id === r.id ? { ...updated, photos: updated.photos ?? x.photos } : x)));
        this.editingFeedback.update((s) => { const n = new Set(s); n.delete(r.id); return n; });
        this.dropDraft(r.id);
        if (!goNext) {
          this.sendingFeedback.set(false);
          this.notify.success('Feedback enviado. Seguimiento marcado como revisado.');
          return;
        }
        // The list may have changed since the page opened: ask again.
        this.dashboardService.getTrainerDashboard().subscribe({
          next: (d) => {
            this.pendingFeedback.set(d.reportsWithoutFeedback ?? []);
            this.dashboardService.notifyChanged();
            this.openNext();
          },
          error: () => this.openNext(),
        });
      },
      error: (err) => {
        this.sendingFeedback.set(false);
        this.feedbackError.set('No se pudo enviar el feedback. Tu texto sigue aquí: inténtalo de nuevo.');
        this.notify.error(err, 'No se pudo enviar el feedback.');
      },
    });
  }

  private openNext(): void {
    this.sendingFeedback.set(false);
    const next = this.nextPending();
    if (!next) {
      this.notify.success('Feedback enviado. No quedan más seguimientos por revisar.');
      return;
    }
    this.notify.success(`Feedback enviado. Siguiente: ${fullName(next.clientFirstName, next.clientLastName)}.`);
    this.router.navigate(['/trainer/clients', next.clientId], { queryParams: { tab: 'progreso' } });
  }

  // ── Small helpers ─────────────────────────────────────────────────────

  subStatusBadge(status: SubscriptionStatus | undefined): string {
    return status === 'ACTIVE' ? 'green' : status === 'PAUSED' ? 'orange' : 'gray';
  }

  deltaSign(val: number | null): string {
    if (val === null) return '';
    return val > 0 ? '+' : '';
  }

  shortDate(iso: string): string {
    const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
}
