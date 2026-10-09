import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { map } from 'rxjs/operators';
import { ReportService } from '../../../core/services/report.service';
import { TaskService } from '../../../core/services/task.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { WeeklyReport } from '../../../shared/models/report.model';
import { POSE_LABEL, ProgressPhoto } from '../../../shared/models/photo.model';
import { ReviewScheduleItem } from '../../../shared/models/task.model';
import { SecureImg } from '../../../shared/components/secure-img';
import { ReportFeedback } from '../../../shared/components/report-feedback';
import { apiErrorMessage } from '../../../shared/utils/download';
import { drafts as draftStore, savedAgo } from '../../../shared/utils/drafts';
import { PhotoLightbox } from '../../client/report/photo-lightbox';
import { hasLegacyMetrics, measureDeltas, weightDeltas } from '../../client/report/report-utils';
import { avatarTone, fullName, initials } from '../dashboard/today-inbox';
import { num, orderedPhotos, shortDay, signed } from '../clients/detail/client-file.utils';
import {
  FilterType, SortType, defaultSort, matchesName, missedReviews, queueAfter, sentAgo, sentOn,
} from './trainer-reports.utils';

/** One figure of the open check-in ("PESO 82,1 kg +0,2"). */
interface Metric {
  label: string;
  value: string;
  delta: number | null;
}

/** Figures shown before "Ver las N medidas" (weight + 3, as the mockup). */
const METRICS_SHOWN = 4;

/** Content width (px) from which the queue and the open check-in sit side by side. */
const TWO_PANES = 860;

/**
 * Check-ins of every client (mockup 22): the review queue on the left (pending first, the ones waiting
 * longest on top), the open check-in on the right (photos by pose, weight and measurements with their
 * change, the client's comment and the feedback with templates and "Enviar y siguiente"). Below the
 * queue, the clients whose review date passed without a check-in ("Recordar") and the ones reviewed
 * today. The open check-in is kept in the URL (?id=); on phones the list and the check-in are two
 * screens.
 */
@Component({
  selector: 'app-trainer-reports',
  imports: [MatIconModule, RouterLink, SecureImg, PhotoLightbox, ReportFeedback],
  templateUrl: './trainer-reports.html',
  styleUrl: './trainer-reports.scss',
})
export class TrainerReports {
  private readonly reportService = inject(ReportService);
  private readonly taskService = inject(TaskService);
  private readonly dashboardService = inject(DashboardService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly poseLabel = POSE_LABEL;
  readonly hasLegacy = hasLegacyMetrics;
  readonly tone = (r: { clientId: number }, name: string) => avatarTone(r.clientId, name);
  readonly num = num;
  readonly signed = signed;

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly reports = signal<WeeklyReport[]>([]);
  readonly schedule = signal<ReviewScheduleItem[] | null>(null);
  readonly scheduleError = signal(false);

  readonly filter = signal<FilterType>('pending');
  readonly sort = signal<SortType>('oldest');
  readonly search = signal('');
  /** Width of the page: two panes from TWO_PANES px. */
  readonly wide = signal(true);

  /** Feedback being written, per report id (same drafts as the client's file). */
  readonly drafts = signal<Record<number, string>>(draftStore.load<Record<number, string>>('report-feedback')?.value ?? {});
  readonly draftSavedAt = signal<number | null>(null);
  /** Reviewed reports whose feedback is being edited again. */
  readonly editing = signal<Set<number>>(new Set());
  readonly savingId = signal<number | null>(null);
  readonly feedbackError = signal<{ id: number; message: string } | null>(null);

  /** "Ver las N medidas" pressed. */
  readonly allMetrics = signal(false);
  readonly remindingId = signal<number | null>(null);
  readonly remindingAll = signal(false);

  readonly lbPhotos = signal<ProgressPhoto[]>([]);
  readonly lbTitle = signal('');
  readonly lbIndex = signal<number | null>(null);

  private readonly feedbackBox = viewChild(ReportFeedback);
  private readonly detailPane = viewChild<ElementRef<HTMLElement>>('detail');
  private readonly now = signal(Date.now());
  private autosaveTimer: ReturnType<typeof setTimeout> | undefined;

  /** ?id= of the open check-in. */
  private readonly queryId = toSignal(
    this.route.queryParamMap.pipe(map((q) => {
      const n = Number(q.get('id'));
      return Number.isInteger(n) && n > 0 ? n : null;
    })),
    { initialValue: null },
  );

  // ── Derived data ──────────────────────────────────────────────────────

  readonly byId = computed(() => new Map(this.reports().map((r) => [r.id, r])));
  readonly deltas = computed(() => weightDeltas(this.reports()));
  readonly mDeltas = computed(() => measureDeltas(this.reports()));
  readonly pendingCount = computed(() => this.reports().filter((r) => r.status === 'PENDING').length);

  /** Number of each check-in among its client's ones ("Semana 4"). */
  readonly numbers = computed(() => {
    const out = new Map<number, number>();
    const seen = new Map<number, number>();
    const asc = [...this.reports()].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    for (const r of asc) {
      const n = (seen.get(r.clientId) ?? 0) + 1;
      seen.set(r.clientId, n);
      out.set(r.id, n);
    }
    return out;
  });

  readonly scheduleByClient = computed(() => new Map((this.schedule() ?? []).map((s) => [s.clientId, s])));

  /** The list of the chosen tab, searched and sorted. */
  readonly queue = computed(() => {
    const f = this.filter();
    const q = this.search();
    const list = this.reports().filter((r) =>
      (f === 'all' || (f === 'pending' ? r.status === 'PENDING' : r.status === 'REVIEWED')) && matchesName(this.clientName(r), q));
    const dir = this.sort() === 'oldest' ? 1 : -1;
    return list.sort((a, b) => dir * (a.createdAt.localeCompare(b.createdAt) || a.id - b.id));
  });

  /** Clients whose review date has passed and haven't sent the check-in (most overdue first). */
  readonly missing = computed(() =>
    (this.schedule() ?? [])
      .filter((s) => s.state === 'OVERDUE' && s.pendingReportId == null && matchesName(s.clientName, this.search()))
      .sort((a, b) => a.daysUntil - b.daysUntil || a.clientName.localeCompare(b.clientName)),
  );
  readonly allMissing = computed(() => (this.schedule() ?? []).filter((s) => s.state === 'OVERDUE' && s.pendingReportId == null));
  readonly remindable = computed(() => this.allMissing().filter((s) => !s.remindedToday));

  /** Check-ins reviewed today (newest first). */
  readonly reviewedToday = computed(() => {
    const today = new Date().toDateString();
    return this.reports()
      .filter((r) => r.status === 'REVIEWED' && r.reviewedAt && new Date(r.reviewedAt).toDateString() === today
        && matchesName(this.clientName(r), this.search()))
      .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? ''));
  });

  /** "22 de 24 clientes han enviado el que les tocaba". */
  readonly upToDate = computed(() => {
    const s = this.schedule();
    if (!s?.length) return null;
    return { sent: s.length - this.allMissing().length, total: s.length };
  });

  /** The open check-in: the one in the URL or, with two panes, the first of the list. */
  readonly selected = computed<WeeklyReport | null>(() => {
    const id = this.queryId();
    const found = id != null ? this.byId().get(id) : undefined;
    if (found) return found;
    return this.wide() ? (this.queue()[0] ?? null) : null;
  });

  /** Position of the open check-in in the list ("1 de 4"). */
  readonly position = computed(() => {
    const r = this.selected();
    const list = this.queue();
    const i = r ? list.findIndex((x) => x.id === r.id) : -1;
    return i < 0 ? null : { index: i, total: list.length, prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
  });

  readonly detail = computed(() => {
    const r = this.selected();
    if (!r) return null;
    const plan = this.scheduleByClient().get(r.clientId) ?? null;
    const metrics: Metric[] = [{ label: 'Peso', value: `${num(r.weight)} kg`, delta: this.deltas().get(r.id) ?? null }];
    const md = this.mDeltas().get(r.id) ?? {};
    // The ones the mockup compares first (waist, chest, arm), then the rest in the plan's order.
    const rank = (label: string) => [/cintura/i, /pecho/i, /brazo/i].findIndex((re) => re.test(label));
    const measures = (r.measurements ?? []).map((m, i) => ({ m, i, k: rank(m.label) }))
      .sort((a, b) => (a.k < 0 ? 9 : a.k) - (b.k < 0 ? 9 : b.k) || a.i - b.i);
    for (const { m } of measures) metrics.push({ label: m.label, value: `${num(m.value)} cm`, delta: md[m.key] ?? null });
    if (r.waist != null && !(r.measurements ?? []).some((m) => /cintura/i.test(m.label))) {
      metrics.push({ label: 'Cintura', value: `${num(r.waist)} cm`, delta: null });
    }
    if (r.bodyFat != null) metrics.push({ label: 'Grasa', value: `${num(r.bodyFat)} %`, delta: null });
    const extras: string[] = [];
    if (r.energyLevel != null) extras.push(`Energía ${r.energyLevel}/10`);
    if (r.dietAdherence != null) extras.push(`Dieta ${r.dietAdherence} %`);
    if (r.trainingAdherence != null) extras.push(`Entreno ${r.trainingAdherence} %`);
    const meta = [sentOn(r.createdAt)];
    if (plan) meta.push(plan.planName, `revisión cada ${plan.frequencyDays} días`);
    return {
      report: r,
      name: this.clientName(r),
      firstName: r.clientFirstName?.trim() || this.clientName(r),
      number: this.checkInLabel(r).toLowerCase(),
      meta: meta.join(' · '),
      photos: orderedPhotos(r.photos ?? []),
      metrics: this.allMetrics() || metrics.length <= METRICS_SHOWN + 1 ? metrics : metrics.slice(0, METRICS_SHOWN),
      hiddenMetrics: metrics.length <= METRICS_SHOWN + 1 ? 0 : metrics.length - 1,
      extras,
      pending: r.status === 'PENDING',
      editing: r.status === 'PENDING' || this.editing().has(r.id),
    };
  });

  /** The pending check-in "Enviar y siguiente" opens after the open one. */
  readonly nextPending = computed(() => {
    const r = this.selected();
    if (!r || r.status !== 'PENDING') return null;
    // The order the trainer is looking at (sort and search) when he is in "Pendientes".
    return queueAfter(this.filter() === 'pending' ? this.queue() : this.pendingQueue(), r.id);
  });
  private readonly pendingQueue = computed(() =>
    this.reports().filter((r) => r.status === 'PENDING')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id),
  );

  readonly draftStatus = computed(() => {
    const at = this.draftSavedAt();
    const r = this.selected();
    if (!at || !r || !this.drafts()[r.id]) return null;
    return `Borrador guardado en este equipo · ${savedAgo(at, this.now())}`;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    const tick = setInterval(() => this.now.set(Date.now()), 5000);
    destroyRef.onDestroy(() => {
      clearInterval(tick);
      if (this.autosaveTimer) { clearTimeout(this.autosaveTimer); this.saveDrafts(); }
    });
    afterNextRender(() => {
      const el = this.host.nativeElement as HTMLElement;
      const measure = () => this.wide.set(el.clientWidth >= TWO_PANES);
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      destroyRef.onDestroy(() => ro.disconnect());
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.reportService.findAll().subscribe({
      next: (r) => {
        this.reports.set(r);
        this.loading.set(false);
        // Opened from a link to a check-in that isn't in the pending tab: show it in its tab.
        const id = this.queryId();
        const target = id != null ? r.find((x) => x.id === id) : undefined;
        if (target && target.status !== 'PENDING') this.setFilter('all');
      },
      error: () => { this.error.set(true); this.loading.set(false); },
    });
    this.loadSchedule();
  }

  loadSchedule(): void {
    this.scheduleError.set(false);
    this.taskService.reviewSchedule().subscribe({
      next: (s) => this.schedule.set(s),
      error: () => { this.schedule.set(null); this.scheduleError.set(true); },
    });
  }

  // ── Labels ────────────────────────────────────────────────────────────

  clientName(r: WeeklyReport): string {
    return r.clientFirstName || r.clientLastName ? fullName(r.clientFirstName, r.clientLastName) : `Cliente #${r.clientId}`;
  }

  initials(r: WeeklyReport): string {
    return initials(r.clientFirstName, r.clientLastName);
  }

  nameInitials(name: string): string {
    const [first, ...rest] = name.trim().split(/\s+/);
    return initials(first, rest.join(' '));
  }

  /** "Semana 4" with a weekly review, "Seguimiento 4" otherwise. */
  checkInLabel(r: WeeklyReport): string {
    const n = this.numbers().get(r.id) ?? 1;
    return this.scheduleByClient().get(r.clientId)?.frequencyDays === 7 ? `Semana ${n}` : `Seguimiento ${n}`;
  }

  sentOnDay(iso: string): string {
    return shortDay(iso, new Date(this.now()));
  }

  ago(r: WeeklyReport): string {
    return sentAgo(r.createdAt, new Date(this.now()));
  }

  /** "Sin enviar · 2 semanas seguidas" / "Tocaba el lunes 5 oct" (+ "· recordado hoy"). */
  missingLine(s: ReviewScheduleItem): { text: string; danger: boolean } {
    const missed = missedReviews(s);
    const unit = s.frequencyDays === 7 ? 'semanas' : 'revisiones';
    let text = missed >= 2 ? `Sin enviar · ${missed} ${unit} seguidas` : `Tocaba el ${sentOn(s.nextReviewDate, false).toLowerCase()}`;
    if (s.lastReminderAt && !s.remindedToday) text += ` · recordado el ${shortDay(s.lastReminderAt, new Date())}`;
    return { text, danger: missed >= 2 };
  }

  // ── Filters and navigation ────────────────────────────────────────────

  setFilter(f: FilterType): void {
    this.filter.set(f);
    this.sort.set(defaultSort(f));
  }

  toggleSort(): void {
    this.sort.update((s) => (s === 'oldest' ? 'newest' : 'oldest'));
  }

  /** Opens a check-in: replaces the URL while moving inside the open pane, adds to the history on phones. */
  open(r: WeeklyReport | null, focusDetail = false): void {
    if (!r) return;
    this.feedbackError.set(null);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { id: r.id },
      replaceUrl: this.wide() || this.queryId() != null,
    });
    if (focusDetail || !this.wide()) {
      setTimeout(() => {
        const el = this.detailPane()?.nativeElement;
        el?.focus({ preventScroll: true });
        // The app scrolls inside the layout's .main, not the window.
        if (!this.wide()) (this.host.nativeElement as HTMLElement).closest('.main')?.scrollTo({ top: 0 });
        else el?.scrollTo({ top: 0 });
      });
    }
  }

  backToList(): void {
    const id = this.selected()?.id;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { id: null } });
    if (id != null) setTimeout(() => this.host.nativeElement.querySelector(`[data-report="${id}"]`)?.focus());
  }

  // ── Feedback ──────────────────────────────────────────────────────────

  draftOf(r: WeeklyReport): string {
    return this.drafts()[r.id] ?? r.coachFeedback ?? '';
  }

  onDraft(r: WeeklyReport, value: string): void {
    this.drafts.update((d) => ({ ...d, [r.id]: value }));
    if (this.feedbackError()?.id === r.id) this.feedbackError.set(null);
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = setTimeout(() => { this.autosaveTimer = undefined; this.saveDrafts(); }, 800);
  }

  saveDraftNow(): void {
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = undefined;
    if (!this.saveDrafts()) this.notify.error('No se pudo guardar el borrador en este equipo (almacenamiento lleno o bloqueado).');
  }

  /** Keeps the drafts on this device (also those of the client's file). */
  private saveDrafts(): boolean {
    const d = this.drafts();
    let ok = true;
    if (Object.keys(d).length) ok = draftStore.save('report-feedback', d);
    else draftStore.clear('report-feedback');
    this.draftSavedAt.set(ok && Object.keys(d).length ? Date.now() : null);
    return ok;
  }

  private dropDraft(id: number): void {
    this.drafts.update((d) => { const n = { ...d }; delete n[id]; return n; });
    this.saveDrafts();
    this.draftSavedAt.set(null);
  }

  editFeedback(r: WeeklyReport): void {
    this.editing.update((s) => new Set(s).add(r.id));
    this.drafts.update((d) => ({ ...d, [r.id]: d[r.id] ?? r.coachFeedback ?? '' }));
    setTimeout(() => this.feedbackBox()?.focus());
  }

  cancelEdit(r: WeeklyReport): void {
    this.editing.update((s) => { const n = new Set(s); n.delete(r.id); return n; });
    this.dropDraft(r.id);
    this.feedbackError.set(null);
  }

  /**
   * Sends the feedback (PATCH /api/reports/{id}/feedback: marks it reviewed and moves the next review)
   * and, from a pending one, opens the next pending check-in. If it fails, the text stays as a draft.
   */
  send(r: WeeklyReport): void {
    const text = this.draftOf(r).trim();
    if (!text) {
      this.feedbackError.set({ id: r.id, message: 'Escribe el feedback antes de enviarlo.' });
      this.feedbackBox()?.focus();
      return;
    }
    if (this.savingId() !== null) return;
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = undefined;
    this.saveDrafts();
    const wasPending = r.status === 'PENDING';
    const next = wasPending ? this.nextPending() : null;
    this.savingId.set(r.id);
    this.feedbackError.set(null);
    this.reportService.setFeedback(r.id, { coachFeedback: text }).subscribe({
      next: (updated) => {
        this.reports.update((list) => list.map((x) => (x.id === r.id ? { ...x, ...updated, photos: updated.photos ?? x.photos } : x)));
        this.editing.update((s) => { const n = new Set(s); n.delete(r.id); return n; });
        this.dropDraft(r.id);
        this.savingId.set(null);
        this.dashboardService.notifyChanged();
        // Its next review moved: refresh the schedule (header and "Faltan por enviar").
        this.loadSchedule();
        if (next) {
          this.notify.success(`Feedback enviado a ${r.clientFirstName ?? 'tu cliente'}. Siguiente: ${this.clientName(next)}.`);
          this.open(next, true);
        } else {
          this.notify.success(wasPending ? 'Feedback enviado. Seguimiento marcado como revisado.' : 'Feedback actualizado.');
          if (wasPending && this.filter() === 'pending' && !this.queryId()) this.open(r);
        }
      },
      error: (err) => {
        this.savingId.set(null);
        this.feedbackError.set({
          id: r.id,
          message: apiErrorMessage(err, 'No se pudo enviar el feedback.') + ' Tu texto sigue aquí: inténtalo de nuevo.',
        });
      },
    });
  }

  // ── Reminders ─────────────────────────────────────────────────────────

  remind(s: ReviewScheduleItem): void {
    if (this.remindingId() !== null || this.remindingAll()) return;
    this.remindingId.set(s.clientId);
    this.taskService.remindReview(s.clientId).subscribe({
      next: (res) => {
        this.remindingId.set(null);
        this.markReminded([res.clientId], res.sentAt);
        this.notify.success(res.emailed
          ? `Recordatorio enviado a ${s.clientName} (aviso en la app y email).`
          : `Aviso enviado a ${s.clientName} (no tiene email).`);
      },
      error: (err) => {
        this.remindingId.set(null);
        this.notify.error(err, 'No se pudo enviar el recordatorio.');
        this.loadSchedule();
      },
    });
  }

  remindAll(): void {
    if (this.remindingAll() || this.remindingId() !== null || !this.remindable().length) return;
    this.remindingAll.set(true);
    this.taskService.remindOverdueReviews().subscribe({
      next: (res) => {
        this.remindingAll.set(false);
        const at = res.reminded[0]?.sentAt ?? new Date().toISOString();
        this.markReminded(res.reminded.map((x) => x.clientId), at);
        const n = res.reminded.length;
        if (n) this.notify.success(n === 1 ? `Recordatorio enviado a ${res.reminded[0].clientName}.` : `Recordatorio enviado a ${n} clientes.`);
        if (res.skipped.length) {
          this.notify.error(res.skipped.map((x) => `${x.clientName}: ${x.reason}`).join(' · '));
          this.loadSchedule();
        }
        if (!n && !res.skipped.length) this.notify.success('No queda nadie por recordar.');
      },
      error: (err) => {
        this.remindingAll.set(false);
        this.notify.error(err, 'No se pudieron enviar los recordatorios.');
      },
    });
  }

  private markReminded(ids: number[], at: string): void {
    const set = new Set(ids);
    this.schedule.update((list) => list?.map((s) => (set.has(s.clientId) ? { ...s, remindedToday: true, lastReminderAt: at } : s)) ?? list);
  }

  // ── Photos ────────────────────────────────────────────────────────────

  openPhotos(photos: ProgressPhoto[], index: number, title: string): void {
    this.lbPhotos.set(photos);
    this.lbTitle.set(title);
    this.lbIndex.set(index);
  }

  thumbs(r: WeeklyReport): ProgressPhoto[] {
    return orderedPhotos(r.photos ?? []).slice(0, 4);
  }
}
