import { formatDate } from '@angular/common';
import { Component, LOCALE_ID, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { DashboardService } from '../../../core/services/dashboard.service';
import { LeadService } from '../../../core/services/lead.service';
import { NotifyService } from '../../../core/services/notify.service';
import { PlanService } from '../../../core/services/plan.service';
import { QuestionnaireView } from '../../../shared/components/questionnaire-view';
import { SecureImg } from '../../../shared/components/secure-img';
import {
  LEAD_STATUS_LABEL,
  LeadCounts,
  LeadDetail,
  LeadStatus,
  LeadSummary,
  QUESTIONNAIRE_TEMPLATE_LABEL,
  QuestionnaireTemplateAdmin,
  QuestionnaireTemplateId,
  questionnaireLabel,
  QvItem,
  SEX_LABEL,
} from '../../../shared/models/lead.model';
import { BILLING_PERIOD_LABEL, BillingPeriod, Plan } from '../../../shared/models/plan.model';
import { ProgressPhoto } from '../../../shared/models/photo.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { PhotoLightbox } from '../../client/report/photo-lightbox';
import { PlanPricingPicker } from '../clients/plan-pricing-picker';
import { ConfirmService } from '../../../core/services/confirm.service';

/** What the list shows: one of the funnel cards, or everything (no card selected). */
type Filter = 'PENDING' | 'QUESTIONNAIRE_SENT' | 'ACCEPTED' | 'REJECTED' | 'DECIDED' | 'ALL';
type Action = 'questionnaire' | 'reject' | 'approve';
type Tone = 'brand' | 'neutral' | 'success' | 'danger' | 'info';

interface FunnelCard { id: Filter; icon: string; label: string; value: string; tone: Tone; }
interface LeadGroup { id: string; title: string; leads: LeadSummary[]; }
interface Step { label: string; sub: string; state: 'done' | 'current' | 'waiting' | 'off' | 'rejected'; icon: string; }
interface SummaryCard { icon: string; title: string; items: QvItem[]; qa: boolean; more: number; }

/** Short status shown in the list and next to the name. */
const ROW_STATUS: Record<LeadStatus, { label: string; tone: Tone }> = {
  QUESTIONNAIRE_COMPLETED: { label: 'Por revisar', tone: 'brand' },
  NEW: { label: 'Nueva', tone: 'info' },
  QUESTIONNAIRE_SENT: { label: 'Enviado', tone: 'neutral' },
  ACCEPTED: { label: 'Aceptada', tone: 'success' },
  REJECTED: { label: 'Rechazada', tone: 'danger' },
};

/** Order of the summary cards: what Adri reads first when deciding (health goes in its own warning). */
const RELEVANT_SECTIONS = [/^entrenamiento/i, /objetivo/i, /h[aá]bitos|estilo de vida/i, /nutrici|aliment/i];
/** Measurements shown first in the summary (the waist is the one that matters most). */
const KEY_MEASURES = [/^cintura/i, /^pecho/i, /^cadera|^gl[uú]teo/i, /^brazo/i];
/** Shorter labels in the summary cards (the full questionnaire keeps the originals). */
const SHORT_LABEL: Record<string, string> = { 'Peso actual': 'Peso', 'Brazo relajado': 'Brazo' };
/** Order of the personal data in the summary: age, height, weight, sex. */
const PERSONAL_ORDER = ['Edad', 'Altura', 'Peso', 'Sexo'];

/** "88.5 kg" → "88,5 kg" (Spanish decimal comma). */
const decimals = (v: string) => v.replace(/(\d)\.(\d)/g, '$1,$2');

/** "Solicitudes": new people who want to train with Adri, from the contact form to the account. */
@Component({
  selector: 'app-trainer-leads',
  imports: [FormsModule, RouterLink, MatIconModule, QuestionnaireView, PlanPricingPicker, SecureImg, PhotoLightbox],
  templateUrl: './trainer-leads.html',
  styleUrl: './trainer-leads.scss',
})
export class TrainerLeads implements OnInit {
  private readonly leadService = inject(LeadService);
  private readonly confirmer = inject(ConfirmService);
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly dashboard = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly locale = inject(LOCALE_ID);

  readonly statusLabel = LEAD_STATUS_LABEL;
  readonly rowStatus = ROW_STATUS;
  readonly leads = signal<LeadSummary[]>([]);
  /** Questionnaires to choose when sending (the originals and the trainer's own). */
  readonly questionnaires = signal<QuestionnaireTemplateAdmin[]>([]);
  readonly templateOptions = computed<[QuestionnaireTemplateId, string][]>(() => {
    const list = this.questionnaires();
    return list.length
      ? list.map((a) => [a.template.id, questionnaireLabel(a.template.id, list)] as [QuestionnaireTemplateId, string])
      : (Object.entries(QUESTIONNAIRE_TEMPLATE_LABEL) as [QuestionnaireTemplateId, string][]);
  });
  readonly templateLabel = QUESTIONNAIRE_TEMPLATE_LABEL;
  readonly sexLabel = SEX_LABEL;
  /** Public "Quiero empezar" form, to share on social media or WhatsApp. */
  readonly formLink = `${location.origin}/empezar`;
  /** Questionnaire to send (the suggested one by default). */
  template: QuestionnaireTemplateId = 'BASICO';
  readonly counts = signal<LeadCounts | null>(null);
  readonly plans = signal<Plan[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<Filter>('PENDING');
  readonly selected = signal<LeadDetail | null>(null);
  readonly loadingDetail = signal(false);
  /** The whole questionnaire is unfolded under the summary. */
  readonly showAll = signal(false);
  readonly copied = signal(false);

  // Photo viewer
  readonly lbIndex = signal<number | null>(null);

  // Action dialog
  readonly action = signal<Action | null>(null);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  message = '';
  planId: number | null = null;
  period: BillingPeriod = 'MONTHLY';
  special = false;
  customPrice: number | null = null;
  customNote = '';
  note = '';

  /** The five counters on top; each one filters the list. */
  readonly funnel = computed<FunnelCard[]>(() => {
    const c = this.counts();
    const n = (v: number | undefined) => (v === undefined ? '—' : String(v));
    const decided = c ? c.accepted + c.rejected : 0;
    return [
      { id: 'PENDING', icon: 'inbox', label: 'Pendientes de decidir', value: n(c ? c.newRequests + c.toReview : undefined), tone: 'brand' },
      { id: 'QUESTIONNAIRE_SENT', icon: 'forward_to_inbox', label: 'Esperando cuestionario', value: n(c?.questionnaireSent), tone: 'neutral' },
      { id: 'ACCEPTED', icon: 'how_to_reg', label: 'Aceptadas', value: n(c?.accepted), tone: 'success' },
      { id: 'REJECTED', icon: 'block', label: 'Rechazadas', value: n(c?.rejected), tone: 'danger' },
      {
        id: 'DECIDED', icon: 'percent', label: 'Aceptadas de las decididas', tone: 'info',
        value: c && decided > 0 ? `${Math.round((c.accepted / decided) * 100)} %` : '—',
      },
    ];
  });

  /** The list, grouped by what has to be done with each request. */
  readonly groups = computed<LeadGroup[]>(() => {
    const list = this.leads();
    const by = (s: LeadStatus, date: (l: LeadSummary) => string | null) =>
      list.filter((l) => l.status === s).sort((a, b) => (date(b) ?? b.createdAt).localeCompare(date(a) ?? a.createdAt));
    const ready: LeadGroup = { id: 'ready', title: 'Listas para decidir', leads: by('QUESTIONNAIRE_COMPLETED', (l) => l.questionnaireCompletedAt) };
    const fresh: LeadGroup = { id: 'new', title: 'Nuevas', leads: by('NEW', (l) => l.createdAt) };
    const waiting: LeadGroup = { id: 'waiting', title: 'Esperando cuestionario', leads: by('QUESTIONNAIRE_SENT', (l) => l.questionnaireSentAt) };
    const accepted: LeadGroup = { id: 'accepted', title: 'Aceptadas', leads: by('ACCEPTED', (l) => l.decidedAt) };
    const rejected: LeadGroup = { id: 'rejected', title: 'Rechazadas', leads: by('REJECTED', (l) => l.decidedAt) };
    const groups: Record<Filter, LeadGroup[]> = {
      PENDING: [ready, fresh, waiting],
      QUESTIONNAIRE_SENT: [waiting],
      ACCEPTED: [accepted],
      REJECTED: [rejected],
      DECIDED: [accepted, rejected],
      ALL: [ready, fresh, waiting, accepted, rejected],
    };
    return groups[this.filter()].filter((g) => g.leads.length > 0);
  });

  readonly filterLabel = computed(() => {
    const f = this.filter();
    return f === 'ALL' ? 'Todas las solicitudes' : f === 'DECIDED' ? 'Decididas' : this.funnel().find((c) => c.id === f)?.label ?? '';
  });

  // ── Detail ───────────────────────────────────────────────────────────────

  /** "Premium · trimestral": the plan chosen in the questionnaire, or the one marked in the form. */
  readonly interest = computed(() => {
    const d = this.selected();
    if (!d) return null;
    const plan = d.questionnaire?.planName ?? d.lead.preferredPlanName;
    if (!plan) return null;
    const period = d.questionnaire?.billingPeriod;
    return period ? `${plan} · ${BILLING_PERIOD_LABEL[period].toLowerCase()}` : plan;
  });

  /** Request → questionnaire sent → received → decision. */
  readonly steps = computed<Step[]>(() => {
    const d = this.selected();
    if (!d) return [];
    const l = d.lead;
    const s = l.status;
    const tpl = d.questionnaireTemplate ? questionnaireLabel(d.questionnaireTemplate, this.questionnaires()) : null;
    const sent: Step = l.questionnaireSentAt
      ? { label: 'Cuestionario enviado', sub: [this.stamp(l.questionnaireSentAt, false), tpl].filter(Boolean).join(' · '), state: 'done', icon: 'check' }
      : s === 'NEW'
        ? { label: 'Cuestionario enviado', sub: 'Pendiente de enviar', state: 'current', icon: 'forward_to_inbox' }
        : { label: 'Cuestionario enviado', sub: 'No se envió', state: 'off', icon: 'forward_to_inbox' };
    const received: Step = l.questionnaireCompletedAt
      ? { label: 'Cuestionario recibido', sub: this.stamp(l.questionnaireCompletedAt, true), state: 'done', icon: 'check' }
      : s === 'QUESTIONNAIRE_SENT'
        ? {
            label: 'Cuestionario recibido', icon: d.questionnaireExpired ? 'link_off' : 'hourglass_top', state: 'waiting',
            sub: d.questionnaireExpired ? 'Enlace caducado' : d.questionnaireExpiresAt ? `Caduca el ${this.day(d.questionnaireExpiresAt)}` : 'Esperando respuesta',
          }
        : { label: 'Cuestionario recibido', sub: '—', state: 'off', icon: 'assignment_turned_in' };
    const decision: Step = s === 'ACCEPTED'
      ? { label: 'Aceptada', sub: l.decidedAt ? this.stamp(l.decidedAt, true) : 'Ya es cliente', state: 'done', icon: 'check' }
      : s === 'REJECTED'
        ? { label: 'Rechazada', sub: l.decidedAt ? this.stamp(l.decidedAt, true) : '—', state: 'rejected', icon: 'block' }
        : s === 'QUESTIONNAIRE_COMPLETED'
          ? { label: 'Tu decisión', sub: 'Aceptar o rechazar', state: 'current', icon: 'how_to_reg' }
          : { label: 'Tu decisión', sub: 'Tras el cuestionario', state: 'off', icon: 'how_to_reg' };
    return [
      { label: 'Solicitud', sub: this.stamp(l.createdAt, true), state: 'done', icon: 'check' },
      sent,
      received,
      decision,
    ];
  });

  /** Answers to health questions that are not "no / nada". */
  readonly healthItems = computed<QvItem[]>(() =>
    (this.selected()?.questionnaire?.sections ?? []).flatMap((s) => s.items).filter((i) => i.health));

  /** Questionnaire in three cards: personal data, measurements and the most relevant section. */
  readonly summary = computed<SummaryCard[]>(() => {
    const q = this.selected()?.questionnaire;
    if (!q) return [];
    const cards: SummaryCard[] = [];
    const take = (items: QvItem[], max: number) => items.slice(0, max);
    if (q.personal.length) {
      const order = (i: QvItem) => { const k = PERSONAL_ORDER.indexOf(i.label); return k === -1 ? PERSONAL_ORDER.length : k; };
      const personal = q.personal.map((i) => ({ ...i, label: SHORT_LABEL[i.label] ?? i.label, value: decimals(i.value.replace(/\s*\(.*\)$/, '')) }))
        .sort((a, b) => order(a) - order(b));
      cards.push({ icon: 'person', title: 'Datos personales', items: take(personal, 4), qa: false, more: Math.max(0, personal.length - 4) });
    }
    if (q.measurements.length) {
      const order = (i: QvItem) => { const k = KEY_MEASURES.findIndex((r) => r.test(i.label)); return k === -1 ? KEY_MEASURES.length : k; };
      const measures = [...q.measurements].sort((a, b) => order(a) - order(b))
        .map((i) => ({ ...i, value: decimals(i.value), label: i.label.replace(/\s*(\/.*|\(circunferencia\))$/i, '') }))
        .map((i) => ({ ...i, label: SHORT_LABEL[i.label] ?? i.label }));
      cards.push({ icon: 'straighten', title: 'Medidas', items: take(measures, 4), qa: false, more: Math.max(0, measures.length - 4) });
    }
    // The section with their goal goes first (the request's objective is the goal answer, cut at 255).
    const objective = this.selected()!.lead.objective.replace(/…$/, '');
    const isGoal = (i: QvItem) => i.value.trim().startsWith(objective.trim());
    const goal = q.sections.find((s) => s.items.some(isGoal));
    const ranked = [...q.sections].sort((a, b) => (a === goal ? -1 : b === goal ? 1 : this.rank(a.title) - this.rank(b.title)));
    for (const s of ranked) {
      if (cards.length >= 3) break;
      const items = s === goal ? [...s.items.filter(isGoal), ...s.items.filter((i) => !isGoal(i))] : s.items;
      cards.push({ icon: 'assignment', title: s.title, items: take(items, 3), qa: true, more: Math.max(0, items.length - 3) });
    }
    return cards;
  });

  readonly answerCount = computed(() => {
    const q = this.selected()?.questionnaire;
    return q ? q.personal.length + q.measurements.length + q.sections.reduce((n, s) => n + s.items.length, 0) : 0;
  });

  /** Questionnaire photos in the shape the photo viewer reads. */
  readonly photos = computed<ProgressPhoto[]>(() => {
    const d = this.selected();
    const day = (d?.lead.questionnaireCompletedAt ?? d?.lead.createdAt ?? '').slice(0, 10);
    return (d?.questionnaire?.photos ?? []).map((p) => ({
      id: p.id, contentUrl: p.url, takenOn: day, clientId: 0, reportId: null, pose: 'OTHER', notes: null,
      trainerComment: null, contentType: '', fileSize: 0, uploadedAt: '',
    }));
  });

  /** One line next to the decision buttons: what happens next. */
  readonly decisionHint = computed(() => {
    const d = this.selected();
    if (!d) return '';
    switch (d.lead.status) {
      case 'NEW': return 'Recibe un email con un enlace personal (válido 14 días) para rellenar el cuestionario';
      case 'QUESTIONNAIRE_SENT':
        return d.questionnaireExpired ? 'El enlace ha caducado: reenvíale uno nuevo'
          : d.questionnaireExpiresAt ? `El enlace caduca el ${this.day(d.questionnaireExpiresAt)}; al reenviarlo se anula el anterior` : '';
      case 'QUESTIONNAIRE_COMPLETED': return 'Al aceptar eliges plan y periodo; recibe un email para activar su cuenta';
      case 'ACCEPTED': return d.activationPending ? '¿No le ha llegado el email? Reenvíale el enlace para activar su cuenta' : '';
      case 'REJECTED': return d.lead.decidedAt ? `Rechazada el ${this.day(d.lead.decidedAt)}` : '';
    }
  });

  ngOnInit(): void {
    this.load();
    this.leadService.questionnaires().subscribe({ next: (q) => this.questionnaires.set(q), error: () => undefined });
    this.planService.findAll(true).subscribe({
      next: (p) => this.plans.set(p),
      error: (err) => this.notify.error(err, 'No se pudieron cargar los planes.'),
    });
    const id = Number(this.route.snapshot.queryParamMap.get('id'));
    if (id) this.open(id);
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.leadService.findAll().subscribe({
      next: (list) => {
        this.leads.set(list);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar las solicitudes.'));
      },
    });
    this.leadService.counts().subscribe({ next: (c) => this.counts.set(c), error: () => undefined });
  }

  /** A card filters the list; the selected one again shows every request. */
  pick(f: Filter): void {
    this.filter.set(this.filter() === f ? 'ALL' : f);
  }

  tone(s: LeadStatus): Tone {
    return ROW_STATUS[s].tone;
  }

  initials(l: LeadSummary): string {
    return ((l.firstName[0] ?? '') + (l.lastName[0] ?? '')).toUpperCase();
  }

  whatsapp(phone: string | null): string | null {
    if (!phone) return null;
    const digits = phone.replace(/\D/g, '');
    return `https://wa.me/${digits.length === 9 ? '34' + digits : digits}`;
  }

  /** Date line of a row in the list. */
  rowDate(l: LeadSummary): string {
    switch (l.status) {
      case 'QUESTIONNAIRE_COMPLETED': return this.stamp(l.questionnaireCompletedAt ?? l.createdAt, false, ' ');
      case 'ACCEPTED': return l.decidedAt ? `Aceptada el ${this.day(l.decidedAt)}` : 'Aceptada';
      case 'REJECTED': return l.decidedAt ? `Rechazada el ${this.day(l.decidedAt)}` : 'Rechazada';
      case 'QUESTIONNAIRE_SENT':
        if (!l.questionnaireSentAt) return 'Enviado';
        return l.questionnaireExpired ? `Enviado el ${this.day(l.questionnaireSentAt)}` : `Enviado ${this.ago(l.questionnaireSentAt)}`;
      default: return this.stamp(l.createdAt, false, ' ');
    }
  }

  /** "Hoy, 08:02", "Ayer, 21:14", "6 oct" (with the time when asked, e.g. "3 oct, 18:40"). */
  stamp(iso: string, withTime: boolean, sep = ', '): string {
    const d = new Date(iso);
    const days = this.daysAgo(d);
    const time = formatDate(d, 'HH:mm', this.locale);
    if (days === 0) return `Hoy${sep}${time}`;
    if (days === 1) return `Ayer${sep}${time}`;
    return withTime ? `${this.day(iso)}${sep}${time}` : this.day(iso);
  }

  /** "6 oct" (and the year when it is not this one). */
  day(iso: string): string {
    const d = new Date(iso);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return formatDate(d, sameYear ? 'd MMM' : 'd MMM y', this.locale).replace(/\./g, '');
  }

  /** "hoy", "ayer", "hace 3 días" or "el 6 oct". */
  ago(iso: string): string {
    const days = this.daysAgo(new Date(iso));
    if (days <= 0) return 'hoy';
    if (days === 1) return 'ayer';
    return days < 30 ? `hace ${days} días` : `el ${this.day(iso)}`;
  }

  private daysAgo(d: Date): number {
    const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    return Math.round((start(new Date()) - start(d)) / 86_400_000);
  }

  private rank(title: string): number {
    const i = RELEVANT_SECTIONS.findIndex((r) => r.test(title));
    return i === -1 ? RELEVANT_SECTIONS.length : i;
  }

  async copyFormLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.formLink);
      this.copied.set(true);
      this.notify.success('Enlace del formulario copiado');
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      this.notify.error(`No se pudo copiar. El enlace es ${this.formLink}`);
    }
  }

  open(id: number, then?: Action): void {
    this.loadingDetail.set(true);
    this.showAll.set(false);
    this.lbIndex.set(null);
    this.router.navigate([], { queryParams: { id }, replaceUrl: true });
    this.leadService.findById(id).subscribe({
      next: (d) => {
        this.selected.set(d);
        this.note = d.trainerNote ?? '';
        this.loadingDetail.set(false);
        if (then) this.startAction(then);
      },
      error: (err) => {
        this.loadingDetail.set(false);
        this.notify.error(err, 'No se pudo abrir la solicitud.');
      },
    });
  }

  close(): void {
    this.selected.set(null);
    this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  startAction(a: Action): void {
    const d = this.selected();
    if (!d) return;
    this.message = '';
    this.submitted.set(false);
    this.template = d.questionnaireTemplate ?? d.suggestedTemplate;
    if (a === 'approve') {
      const q = d.questionnaire;
      this.planId = q?.planId ?? d.lead.preferredPlanId ?? this.plans()[0]?.id ?? null;
      this.period = q?.billingPeriod ?? 'MONTHLY';
      this.special = false;
      this.customPrice = null;
      this.customNote = '';
    }
    this.action.set(a);
  }

  async confirmAction(): Promise<void> {
    const d = this.selected();
    const a = this.action();
    if (!d || !a) return;
    this.submitted.set(true);
    if (a === 'approve' && (!this.planId || (this.special && (this.customPrice === null || this.customPrice < 0)))) return;
    this.busy.set(true);
    try {
      const id = d.lead.id;
      let updated: LeadDetail;
      if (a === 'questionnaire') {
        updated = await firstValueFrom(this.leadService.sendQuestionnaire(id, this.message, this.template));
        this.notify.success(`Cuestionario enviado a ${d.lead.firstName}`);
      } else if (a === 'reject') {
        updated = await firstValueFrom(this.leadService.reject(id, this.message));
        this.notify.success(`Se ha enviado el email a ${d.lead.firstName}`);
      } else {
        updated = await firstValueFrom(this.leadService.approve(id, {
          planId: this.planId!,
          billingPeriod: this.period,
          customPrice: this.special ? this.customPrice : null,
          customPriceNote: this.special ? this.customNote || null : null,
          message: this.message || null,
        }));
        this.notify.success(`¡${d.lead.firstName} ya es cliente! Le hemos enviado el email para activar su cuenta.`);
      }
      this.selected.set(updated);
      this.action.set(null);
      this.load();
      this.dashboard.notifyChanged();
    } catch (err) {
      this.notify.error(err, 'No se pudo completar la acción.');
    } finally {
      this.busy.set(false);
    }
  }

  resendActivation(): void {
    const d = this.selected();
    if (!d) return;
    this.leadService.resendActivation(d.lead.id).subscribe({
      next: () => this.notify.success('Enlace de activación reenviado'),
      error: (err) => this.notify.error(err, 'No se pudo reenviar.'),
    });
  }

  saveNote(): void {
    const d = this.selected();
    if (!d || (d.trainerNote ?? '') === this.note) return;
    this.leadService.updateNote(d.lead.id, this.note || null).subscribe({
      next: (u) => {
        this.selected.set(u);
        this.notify.success('Nota guardada');
      },
      error: (err) => this.notify.error(err, 'No se pudo guardar la nota.'),
    });
  }

  async remove(): Promise<void> {
    const d = this.selected();
    if (!d) return;
    if (!await this.confirmer.ask(`¿Eliminar la solicitud de ${d.lead.firstName} ${d.lead.lastName}? Se borrarán también sus respuestas de salud.`)) return;
    this.leadService.delete(d.lead.id).subscribe({
      next: () => {
        this.notify.success('Solicitud eliminada');
        this.close();
        this.load();
        this.dashboard.notifyChanged();
      },
      error: (err) => this.notify.error(err, 'No se pudo eliminar.'),
    });
  }
}
