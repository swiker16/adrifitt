import { Component, DestroyRef, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { ClientService } from '../../../core/services/client.service';
import { PlanService } from '../../../core/services/plan.service';
import { NotifyService } from '../../../core/services/notify.service';
import { LeadService } from '../../../core/services/lead.service';
import {
  QUESTIONNAIRE_TEMPLATE_LABEL, QuestionnaireTemplateAdmin, QuestionnaireTemplateId, SEX_LABEL, Sex, questionnaireLabel,
} from '../../../shared/models/lead.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { Client, ClientOverview, CreateClientRequest } from '../../../shared/models/client.model';
import { BillingPeriod, Plan } from '../../../shared/models/plan.model';
import { PlanPricingPicker } from './plan-pricing-picker';
import { autosaveForm, draftAge, drafts as draftStore } from '../../../shared/utils/drafts';
import { avatarTone, fullName, initials } from '../dashboard/today-inbox';
import { ImportInvitesBanner } from '../../../shared/components/import-invites-banner';
import {
  ClientRow, FILTERS, FilterKey, SORTS, SortKey, adherenceTitle, matchesFilter, normalize, priceText, reviewCell,
  rowStatus, searchText, sortRows, spark, sparkLabel, subtitle,
} from './clients-overview.utils';

type CopyKind = 'username' | 'password' | 'link' | 'both';

/** Rows shown at first and added by "Ver más". */
const PAGE = 20;

/**
 * Trainer's client list (mockup 20): summary, status filters with counters, order (risk by default), the
 * table with the traffic light, plan, 4-week activity, next review and adherence (cards on narrow
 * screens) and the new-client side panel (draft, ?new, credentials dialog).
 */
@Component({
  selector: 'app-clients-list',
  imports: [RouterLink, ReactiveFormsModule, MatIconModule, A11yModule, PlanPricingPicker, ImportInvitesBanner],
  templateUrl: './clients-list.html',
  styleUrl: './clients-list.scss',
})
export class ClientsList {
  private readonly clientService = inject(ClientService);
  private readonly planService = inject(PlanService);
  private readonly notify = inject(NotifyService);
  private readonly fb = inject(FormBuilder);
  private readonly leadService = inject(LeadService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly today = new Date();
  readonly filters = FILTERS;
  readonly sorts = SORTS;

  readonly clients = signal<Client[]>([]);
  readonly overview = signal<Map<number, ClientOverview> | null>(null);
  readonly overviewError = signal(false);
  readonly plans = signal<Plan[]>([]);
  readonly plansError = signal<string | null>(null);
  readonly loading = signal(true);
  readonly error = signal(false);
  readonly showForm = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  readonly createdInfo = signal<{ name: string; email: string; username: string; password: string } | null>(null);
  readonly copied = signal<CopyKind | null>(null);
  /** Public download page to share with the new client. */
  readonly appLink = `${location.origin}/app`;

  // Billing period + special conditions of the new client's subscription.
  readonly period = signal<BillingPeriod>('MONTHLY');
  readonly special = signal(false);
  readonly customPrice = signal<number | null>(null);
  readonly customNote = signal('');
  readonly submitted = signal(false);

  // ── Filters (kept in the URL: ?estado=riesgo&orden=az) ──
  readonly search = signal('');
  readonly filter = signal<FilterKey>('todos');
  readonly sort = signal<SortKey>('riesgo');

  readonly rows = computed<ClientRow[]>(() => {
    const ov = this.overview();
    return this.clients().map((c) => {
      const o = ov?.get(c.id) ?? null;
      return { client: c, o, name: fullName(c.firstName, c.lastName), status: rowStatus(c, o, this.today) };
    });
  });

  private readonly searched = computed(() => {
    const q = normalize(this.search());
    const rows = this.rows();
    return q ? rows.filter((r) => searchText(r.client).includes(q)) : rows;
  });

  /** Counter of each chip (over the search). */
  readonly counts = computed(() => {
    const rows = this.searched();
    const counts = {} as Record<FilterKey, number>;
    for (const f of FILTERS) counts[f.key] = rows.filter((r) => matchesFilter(r, f.key)).length;
    return counts;
  });

  readonly filtered = computed(() => sortRows(this.searched().filter((r) => matchesFilter(r, this.filter())), this.sort()));

  /** Rows on screen: back to the first page when the filters change. */
  readonly limit = linkedSignal({ source: () => [this.search(), this.filter(), this.sort()], computation: () => PAGE });
  readonly shown = computed(() => this.filtered().slice(0, this.limit()));
  readonly remaining = computed(() => this.filtered().length - this.shown().length);

  /** "24 activos · 3 en riesgo · 2 con pago pendiente". */
  readonly summary = computed(() => {
    const rows = this.rows();
    if (!this.overview()) return null;
    return {
      active: rows.filter((r) => r.o?.subscriptionStatus === 'ACTIVE').length,
      risk: rows.filter((r) => matchesFilter(r, 'riesgo')).length,
      payment: rows.filter((r) => matchesFilter(r, 'pago')).length,
    };
  });

  readonly sortLabel = computed(() => ({ riesgo: 'ordenado por riesgo', recientes: 'los más recientes primero', az: 'de la A a la Z' })[this.sort()]);

  /** "Email a clientes": the email screen with the clients on screen as recipients (all when nothing is filtered). */
  readonly emailQuery = computed<{ nuevo: number; para?: string }>(() => {
    const narrowed = this.filter() !== 'todos' || !!normalize(this.search());
    const ids = this.filtered().map((r) => r.client.id);
    return narrowed && ids.length ? { nuevo: 1, para: ids.join(',') } : { nuevo: 1 };
  });

  readonly form = this.fb.group({
    firstName:  this.fb.nonNullable.control('', Validators.required),
    lastName:   this.fb.nonNullable.control('', Validators.required),
    phone:      this.fb.nonNullable.control('', Validators.required),
    birthDate:  this.fb.nonNullable.control('', Validators.required),
    objective:  this.fb.nonNullable.control('', Validators.required),
    email:      this.fb.nonNullable.control('', [Validators.required, Validators.email]),
    notes:      this.fb.nonNullable.control(''),
    planId:     this.fb.control<number | null>(null, Validators.required),
    sex:        this.fb.control<Sex | null>(null),
    /** Initial questionnaire emailed with the welcome: mandatory. */
    questionnaireTemplate: this.fb.control<QuestionnaireTemplateId | null>(null, Validators.required),
  });

  readonly sexOptions = Object.entries(SEX_LABEL) as [Sex, string][];
  readonly questionnaires = signal<QuestionnaireTemplateAdmin[]>([]);
  readonly templateOptions = computed<[QuestionnaireTemplateId, string][]>(() => {
    const list = this.questionnaires();
    return list.length
      ? list.map((a) => [a.template.id, questionnaireLabel(a.template.id, list)] as [QuestionnaireTemplateId, string])
      : (Object.entries(QUESTIONNAIRE_TEMPLATE_LABEL) as [QuestionnaireTemplateId, string][]);
  });
  /** The trainer picked a questionnaire by hand: the suggestion no longer replaces it. */
  private templatePicked = false;

  /** Premium (by sex) when the plan includes body measurements, the basic one otherwise (as for requests). */
  suggestedTemplate(): QuestionnaireTemplateId {
    const { planId, sex } = this.form.getRawValue();
    const measurements = !!this.plans().find((p) => p.id === planId)?.bodyMeasurements;
    return !measurements ? 'BASICO' : sex === 'MUJER' ? 'PREMIUM_MUJER' : 'PREMIUM_HOMBRE';
  }

  pickTemplate(id: QuestionnaireTemplateId): void {
    this.templatePicked = true;
    this.form.controls.questionnaireTemplate.setValue(id);
    this.form.markAsDirty();
  }

  /** When the new-client form was recovered from a draft. */
  readonly draftAt = signal<number | null>(null);
  /** Last automatic save of the draft (footer of the panel). */
  readonly savedAt = signal<number | null>(null);

  constructor() {
    const d = draftStore.load<Record<string, unknown>>('client-new');
    if (d) {
      this.form.patchValue(d.value);
      this.form.markAsDirty();
      this.draftAt.set(d.savedAt);
      this.savedAt.set(d.savedAt);
      this.showForm.set(true);
    }
    autosaveForm(this.form, () => 'client-new', inject(DestroyRef), (at) => this.savedAt.set(at));
    this.templatePicked = !!this.form.controls.questionnaireTemplate.value;
    // Until the trainer picks one, the questionnaire follows the plan and the sex.
    const suggest = () => {
      if (!this.templatePicked) this.form.controls.questionnaireTemplate.setValue(this.suggestedTemplate(), { emitEvent: false });
    };
    this.form.controls.planId.valueChanges.subscribe(suggest);
    this.form.controls.sex.valueChanges.subscribe(suggest);
    this.leadService.questionnaires().subscribe({ next: (q) => this.questionnaires.set(q), error: () => {} });
    this.load();
    this.planService.findAll(true).subscribe({
      next: (p) => {
        this.plans.set([...p].sort((a, b) => a.monthlyPrice - b.monthlyPrice));
        if (!this.templatePicked) this.form.controls.questionnaireTemplate.setValue(this.suggestedTemplate(), { emitEvent: false });
      },
      error: (err) => this.plansError.set(apiErrorMessage(err, 'No se pudieron cargar los planes.')),
    });

    const q = this.route.snapshot.queryParamMap;
    if (q.has('new')) this.showForm.set(true);
    const estado = q.get('estado') as FilterKey | null;
    if (estado && FILTERS.some((f) => f.key === estado)) this.filter.set(estado);
    const orden = q.get('orden') as SortKey | null;
    if (orden && SORTS.some((s) => s.key === orden)) this.sort.set(orden);

    // Filters, order and the open panel in the URL (without new history entries).
    effect(() => {
      const queryParams = {
        estado: this.filter() === 'todos' ? null : this.filter(),
        orden: this.sort() === 'riesgo' ? null : this.sort(),
        new: this.showForm() ? '' : null,
      };
      this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.clientService.findAll().subscribe({
      next: (data) => {
        this.clients.set(data);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
    this.loadOverview();
  }

  loadOverview(): void {
    this.overviewError.set(false);
    this.clientService.overview().subscribe({
      next: (list) => this.overview.set(new Map(list.map((o) => [o.clientId, o]))),
      error: () => this.overviewError.set(true),
    });
  }

  // ── Template helpers ──
  readonly initials = (c: Client) => initials(c.firstName, c.lastName);
  readonly tone = (c: Client) => avatarTone(c.id, fullName(c.firstName, c.lastName));
  readonly subtitle = (c: Client) => subtitle(c, this.today);
  readonly priceText = priceText;
  readonly spark = spark;
  readonly sparkLabel = sparkLabel;
  readonly review = (o: ClientOverview) => reviewCell(o, this.today);
  readonly adherenceTitle = adherenceTitle;

  /** Colour of the activity bars: green when fine, the last one red/amber when at risk. */
  sparkTone(r: ClientRow): string {
    switch (r.status.key) {
      case 'ok': case 'norutine': return 'good';
      case 'risk': return r.o?.risk?.level === 'HIGH' ? 'high' : 'warn';
      case 'payment': return 'warn';
      default: return '';
    }
  }

  open(r: ClientRow, event?: MouseEvent): void {
    // Ctrl/⌘-click on the row opens the file in a new tab, as the link does.
    if (event && (event.ctrlKey || event.metaKey)) {
      window.open(this.router.serializeUrl(this.router.createUrlTree(['/trainer/clients', r.client.id])), '_blank');
      return;
    }
    this.router.navigate(['/trainer/clients', r.client.id]);
  }

  setFilter(f: FilterKey): void {
    this.filter.set(f);
  }

  showMore(): void {
    this.limit.update((n) => n + PAGE);
  }

  // ── New client panel ──

  openForm(): void {
    this.formError.set(null);
    this.showForm.set(true);
  }

  closeForm(): void {
    if (this.saving()) return;
    this.showForm.set(false);
    this.formError.set(null);
    // The draft stays: opening the panel again brings it back (Descartar empties it).
    if (this.form.dirty) {
      this.draftAt.set(this.savedAt() ?? Date.now());
    }
  }

  discardClientDraft(): void {
    this.resetForm();
  }

  draftAge(at: number): string {
    return draftAge(at);
  }

  private resetForm(): void {
    draftStore.clear('client-new');
    this.draftAt.set(null);
    this.savedAt.set(null);
    this.form.reset();
    this.templatePicked = false;
    this.form.controls.questionnaireTemplate.setValue(this.suggestedTemplate(), { emitEvent: false });
    this.period.set('MONTHLY');
    this.special.set(false);
    this.customPrice.set(null);
    this.customNote.set('');
    this.submitted.set(false);
  }

  private specialInvalid(): boolean {
    if (!this.special()) return false;
    const c = this.customPrice();
    return c === null || !Number.isFinite(c) || c < 0;
  }

  save(): void {
    this.submitted.set(true);
    if (this.form.invalid || this.specialInvalid()) {
      this.form.markAllAsTouched();
      // Take the trainer to the first field to fix.
      setTimeout(() => document.querySelector<HTMLElement>('.drawer .ng-invalid:not(form), .drawer .err')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return;
    }
    if (this.saving()) return;

    this.saving.set(true);
    this.formError.set(null);

    const raw = this.form.getRawValue();
    // trainerId is optional: the backend assigns the logged-in trainer.
    const payload: CreateClientRequest = {
      firstName: raw.firstName.trim(),
      lastName:  raw.lastName.trim(),
      phone:     raw.phone.trim(),
      birthDate: raw.birthDate,
      objective: raw.objective.trim(),
      email:     raw.email.trim(),
      planId:    raw.planId!,
      billingPeriod: this.period(),
      customPrice: this.special() ? this.customPrice() : null,
      customPriceNote: this.special() ? this.customNote().trim() || null : null,
      notes:     raw.notes?.trim() || undefined,
      questionnaireTemplate: raw.questionnaireTemplate!,
      sex:       raw.sex,
    };

    this.clientService.create(payload).subscribe({
      next: (res) => {
        this.clients.update((list) => [res.client, ...list]);
        this.loadOverview();
        this.createdInfo.set({
          name: `${res.client.firstName} ${res.client.lastName}`,
          email: res.client.email ?? payload.email,
          username: res.username,
          password: res.temporaryPassword,
        });
        this.saving.set(false);
        this.resetForm();
        this.showForm.set(false);
      },
      error: (err) => {
        this.saving.set(false);
        this.formError.set(
          apiErrorMessage(err, err?.status === 409 ? 'Ya existe un usuario con ese email.' : 'No se pudo crear el cliente.')
        );
      },
    });
  }

  async copy(kind: CopyKind): Promise<void> {
    const info = this.createdInfo();
    if (!info) return;
    const text =
      kind === 'username' ? info.username
      : kind === 'password' ? info.password
      : kind === 'link' ? this.appLink
      : `¡Hola ${info.name.split(' ')[0]}! Ya tienes tu cuenta en AdriFitt 💪\n\n`
        + `📲 Descarga la app: ${this.appLink}\n`
        + `👤 Usuario: ${info.username}\n`
        + `🔑 Contraseña temporal: ${info.password}\n\n`
        + `Al entrar te pedirá que la cambies.`;
    try {
      await navigator.clipboard.writeText(text);
      this.copied.set(kind);
      setTimeout(() => this.copied.set(null), 2000);
    } catch {
      this.notify.error('No se pudo copiar. Selecciona el texto y cópialo manualmente.');
    }
  }

  closeCreated(): void {
    this.createdInfo.set(null);
    this.copied.set(null);
  }
}
