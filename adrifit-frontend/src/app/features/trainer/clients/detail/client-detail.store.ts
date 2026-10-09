import { Injectable, computed, inject, signal } from '@angular/core';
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
import { QuestionnaireView as QuestionnaireData } from '../../../../shared/models/lead.model';
import { ChartPoint } from '../../../../shared/components/line-chart';
import { saveBlob } from '../../../../shared/utils/download';
import { measureDeltas } from '../../../client/report/report-utils';

export type DetailTab =
  | 'resumen' | 'suscripciones' | 'pagos' | 'rutinas' | 'entrenos' | 'dietas' | 'reportes'
  | 'analiticas' | 'progreso' | 'fotos' | 'notas' | 'cuestionario';

/** The component that shows each tab. */
export type TabGroup = 'summary' | 'plan' | 'progress' | 'payments' | 'notes';

export const TAB_GROUP: Record<DetailTab, TabGroup> = {
  resumen: 'summary',
  suscripciones: 'payments', pagos: 'payments',
  rutinas: 'plan', entrenos: 'plan', dietas: 'plan',
  reportes: 'progress', progreso: 'progress', fotos: 'progress', analiticas: 'progress',
  notas: 'notes', cuestionario: 'notes',
};

/**
 * State of the client's file (trainer): what the server gives about the client and what each tab is
 * doing. One per page (provided by the container), shared by the header and the tabs, so switching
 * tabs keeps what was being written.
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

  readonly subStatusLabel = SUBSCRIPTION_STATUS_LABEL;
  readonly periodLabel = BILLING_PERIOD_LABEL;
  readonly periodSuffix = BILLING_PERIOD_SUFFIX;

  /** Id of the client shown (route param). */
  readonly clientId = signal(0);

  /** Initial questionnaire (clients that came through a request). */
  readonly questionnaire = signal<QuestionnaireData | null>(null);
  readonly client = signal<Client | null>(null);
  readonly reports = signal<WeeklyReport[]>([]);
  /** Change of every body measurement vs the previous check-in. */
  readonly mDeltas = computed(() => measureDeltas(this.reports()));
  readonly loading = signal(true);
  readonly error = signal(false);

  readonly activeTab = signal<DetailTab>('resumen');
  readonly tabGroup = computed(() => TAB_GROUP[this.activeTab()]);

  // ── Plan and subscription ──
  readonly plans = signal<Plan[]>([]);
  readonly subscription = signal<Subscription | null>(null);
  readonly subscriptionHistory = signal<Subscription[]>([]);
  readonly selectedPlanId = signal<number | null>(null);
  readonly savingPlan = signal(false);
  readonly planMessage = signal<string | null>(null);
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
  readonly reviewingAnalysis = signal<ClientAnalysis | null>(null);
  readonly reviewNote = signal('');
  readonly savingReview = signal(false);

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

  // ── Progress photos ──
  readonly photos = signal<ProgressPhoto[]>([]);
  readonly photosLoading = signal(false);
  readonly photosError = signal(false);
  readonly viewingPhoto = signal<ProgressPhoto | null>(null);
  readonly commentDrafts = signal<Record<number, string>>({});
  readonly savingCommentId = signal<number | null>(null);

  // ── Check-ins ──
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
    return (l.weight - f.weight);
  });

  readonly waistDelta = computed(() => {
    const l = this.latestReport(), f = this.firstReport();
    if (!l?.waist || !f?.waist || l === f) return null;
    return (l.waist - f.waist);
  });

  readonly bodyFatDelta = computed(() => {
    const l = this.latestReport(), f = this.firstReport();
    if (!l?.bodyFat || !f?.bodyFat || l === f) return null;
    return (l.bodyFat - f.bodyFat);
  });

  readonly progressChartData = computed(() => {
    return [...this.reports()].reverse().map(r => ({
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

  readonly initials = computed(() => {
    const c = this.client();
    return c ? (c.firstName[0] ?? '') + (c.lastName[0] ?? '') : '';
  });

  /**
   * ?tab= opens a tab (links from "Hoy"): the current names or the ones of the redesigned file
   * (mockup 06: progreso = check-ins, plan = routines). ?asignar=rutina also opens "Asignar rutina".
   */
  openTabFromLink(tab: string | undefined, asignar: string | undefined): void {
    const aliases: Record<string, DetailTab> = { progreso: 'reportes', plan: 'rutinas' };
    const all = Object.keys(TAB_GROUP) as DetailTab[];
    const wanted = (tab ?? '').toLowerCase();
    const found = aliases[wanted] ?? all.find((t) => t === wanted);
    if (found) this.activeTab.set(found);
    if (asignar === 'rutina') {
      this.activeTab.set('rutinas');
      this.showAssignWorkout.set(true);
    }
  }

  load(clientId: number): void {
    this.clientId.set(clientId);
    this.loading.set(true);
    this.leadService.questionnaireOfClient(clientId).subscribe({
      next: (q) => this.questionnaire.set(q),
      error: (err) => this.notify.error(err, 'No se pudo cargar el cuestionario inicial del cliente.'),
    });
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
    this.reportService.findByClient(clientId).subscribe({
      next: (r) => this.reports.set(r),
      error: () => this.reports.set([]),
    });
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
    this.dietService.findAll().subscribe({
      next: (d) => this.diets.set(d.filter(x => x.active)),
      error: () => this.diets.set([]),
    });
  }

  loadClientDiet(): void {
    const clientId = this.clientId();
    this.dietService.getActiveForClient(clientId).subscribe({
      next: (cd) => { this.clientDiet.set(cd); this.selectedDietId.set(cd.dietId); },
      error: () => this.clientDiet.set(null),
    });
    this.dietService.getHistoryForClient(clientId).subscribe({
      next: (h) => this.dietHistory.set(h),
      error: () => this.dietHistory.set([]),
    });
  }

  loadClientAnalyses(): void {
    this.analysesLoading.set(true);
    this.analysisService.getForClient(this.clientId()).subscribe({
      next: (list) => { this.clientAnalyses.set(list); this.analysesLoading.set(false); },
      error: () => { this.analysesLoading.set(false); },
    });
  }

  loadClientWorkout(): void {
    const clientId = this.clientId();
    this.workoutService.getActiveForClient(clientId).subscribe({
      next: (cw) => {
        this.clientWorkout.set(cw);
        this.selectedWorkoutId.set(cw.workout.id);
      },
      error: () => this.clientWorkout.set(null),
    });
    this.workoutService.getHistoryForClient(clientId).subscribe({
      next: (h) => this.workoutHistory.set(h),
      error: () => this.workoutHistory.set([]),
    });
  }

  loadSubscription(): void {
    const clientId = this.clientId();
    this.subscriptionService.getActive(clientId).subscribe({
      next: (s) => {
        this.subscription.set(s);
        this.selectedPlanId.set(s.planId);
      },
      error: () => this.subscription.set(null),
    });
    this.subscriptionService.getHistory(clientId).subscribe({
      next: (h) => this.subscriptionHistory.set(h),
      error: () => this.subscriptionHistory.set([]),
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
        const drafts: Record<number, string> = {};
        for (const p of list) drafts[p.id] = p.trainerComment ?? '';
        this.commentDrafts.set(drafts);
        this.photosLoading.set(false);
      },
      error: () => {
        this.photosError.set(true);
        this.photosLoading.set(false);
      },
    });
  }

  // ── Actions shared by several tabs and the header ─────────────────────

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

  moveLightbox(delta: number): void {
    const lb = this.lightbox();
    if (!lb) return;
    const n = lb.photos.length;
    this.lightbox.set({ ...lb, index: (lb.index + delta + n) % n });
  }

  /** A card of the loads panel: open that exercise's charts in "Entrenos". */
  showExercise(name: string): void {
    this.selectedExercise.set(name);
    this.activeTab.set('entrenos');
  }

  subStatusBadge(status: SubscriptionStatus | undefined): string {
    return status === 'ACTIVE' ? 'green' : status === 'PAUSED' ? 'orange' : 'gray';
  }

  deltaSign(val: number | null): string {
    if (val === null) return '';
    return val > 0 ? '+' : '';
  }

  deltaClass(val: number | null, lowerIsBetter = true): string {
    if (val === null || val === 0) return 'neutral';
    const improved = lowerIsBetter ? val < 0 : val > 0;
    return improved ? 'positive' : 'negative';
  }

  shortDate(iso: string): string {
    const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso);
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
}
