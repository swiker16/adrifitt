import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, switchMap } from 'rxjs';
import { EmailService } from '../../../core/services/email.service';
import { ClientService } from '../../../core/services/client.service';
import { NotifyService } from '../../../core/services/notify.service';
import { Client, ClientOverview } from '../../../shared/models/client.model';
import {
  EMAIL_STATUS_LABEL,
  EMAIL_TYPE_LABEL,
  EMAIL_VARIABLES,
  EmailMessage,
  EmailPreview,
  EmailStatus,
  EmailType,
} from '../../../shared/models/email.model';
import { drafts as draftStore } from '../../../shared/utils/drafts';
import { DraftNotice } from '../../../shared/components/draft-notice';

/** Inbox chips: groups of e-mail types. */
type TypeGroup = 'all' | 'payments' | 'feedback' | 'custom' | 'accounts' | 'leads' | 'errors';
/** "Para": every active client, the ones picked one by one, or a group. */
type ToMode = 'all' | 'pick' | 'group';

interface RecipientGroup {
  key: string;
  label: string;
  /** Shorter label for the quick chips. */
  short: string;
  icon: string;
  ids: number[];
}

interface ComposeDraft {
  subject: string;
  body: string;
  mode?: ToMode;
  group?: string | null;
  /** Drafts written before the redesign. */
  allActive?: boolean;
  ids: number[];
}

const TYPE_GROUPS: { key: Exclude<TypeGroup, 'all' | 'errors'>; label: string; types: EmailType[] }[] = [
  { key: 'payments', label: 'Pagos', types: ['PAYMENT_DUE', 'PAYMENT_RECEIPT', 'SUBSCRIPTION'] },
  { key: 'feedback', label: 'Feedback', types: ['REPORT_FEEDBACK', 'REVIEW_REMINDER'] },
  { key: 'custom', label: 'Personalizados', types: ['CUSTOM'] },
  { key: 'accounts', label: 'Cuentas', types: ['WELCOME', 'PASSWORD_RESET', 'ACCOUNT_ACTIVATION'] },
  { key: 'leads', label: 'Solicitudes', types: ['LEAD_RECEIVED', 'LEAD_NOTIFICATION', 'QUESTIONNAIRE_INVITE', 'LEAD_REJECTED'] },
];

/** Hidden in the stored copy (see EmailSecrets in the backend): such an e-mail can't be sent again as it is. */
const HIDDEN_MARKS = ['[enlace oculto]', '[contraseña oculta]'];
const TONES = ['brand', 'info', 'violet', 'success', 'warning'] as const;

@Component({
  selector: 'app-trainer-emails',
  imports: [MatIconModule, FormsModule, DatePipe, DraftNotice, RouterLink, RouterLinkActive],
  templateUrl: './trainer-emails.html',
  styleUrl: './trainer-emails.scss',
})
export class TrainerEmails {
  private readonly emailService = inject(EmailService);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly tabs = [
    { link: '/trainer/emails', label: 'Emails' },
    { link: '/trainer/testimonials', label: 'Testimonios' },
  ];
  readonly typeLabel = EMAIL_TYPE_LABEL;
  readonly statusLabel = EMAIL_STATUS_LABEL;
  readonly variables = EMAIL_VARIABLES;

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly emails = signal<EmailMessage[]>([]);
  readonly clients = signal<Client[]>([]);
  readonly overview = signal<ClientOverview[]>([]);
  /** "test" while e-mails are kept in the outbox without leaving the server. */
  readonly mode = signal<string | null>(null);
  readonly testMode = computed(() => (this.mode() ?? this.emails()[0]?.mode) === 'test');

  readonly clientFilter = signal<number | null>(null);
  readonly typeFilter = signal<TypeGroup>('all');

  readonly sortedClients = computed(() =>
    [...this.clients()].sort((a, b) => this.fullName(a).localeCompare(this.fullName(b), 'es')),
  );
  private readonly clientById = computed(() => new Map(this.clients().map((c) => [c.id, c])));

  readonly errorCount = computed(() => this.emails().filter((e) => e.status === 'FAILED').length);
  /** Type chips that have e-mails (the one picked always stays). */
  readonly typeChips = computed(() => {
    const present = new Set(this.emails().map((e) => e.type));
    return TYPE_GROUPS.filter((g) => g.key === this.typeFilter() || g.types.some((t) => present.has(t)));
  });

  readonly filtered = computed(() => {
    const f = this.typeFilter();
    const group = TYPE_GROUPS.find((g) => g.key === f);
    return this.emails()
      .filter((e) => (f === 'errors' ? e.status === 'FAILED' : !group || group.types.includes(e.type)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  // ── Reading ──────────────────────────────────────────────────────────
  readonly selectedId = signal<number | null>(null);
  readonly selected = computed(() => this.emails().find((e) => e.id === this.selectedId()) ?? null);
  readonly selectedHtml = computed<SafeHtml | null>(() => {
    const e = this.selected();
    // Only ever rendered inside <iframe sandbox=""> (no scripts, no same-origin).
    return e ? this.sanitizer.bypassSecurityTrustHtml(this.framed(e.htmlBody ?? '', 0.9)) : null;
  });
  readonly retrying = signal<number | null>(null);

  // ── Compose ──────────────────────────────────────────────────────────
  readonly composing = signal(false);
  readonly sending = signal(false);
  readonly composeError = signal<string | null>(null);
  readonly toMode = signal<ToMode>('pick');
  readonly group = signal<string | null>(null);
  readonly selectedIds = signal<Set<number>>(new Set());
  readonly search = signal('');
  readonly subject = signal('');
  readonly body = signal('');
  /** When the email being written was recovered from a draft. */
  readonly draftAt = signal<number | null>(null);
  /** The draft was written to this device after the last change. */
  readonly draftSaved = signal(false);
  readonly suggestOpen = signal(false);
  readonly activeSuggestion = signal(0);
  private readonly bodyField = viewChild<ElementRef<HTMLTextAreaElement>>('bodyField');

  /** Clients with an active subscription (what "Todos los activos" sends to, like the server). */
  readonly activeIds = computed(() =>
    this.overview()
      .filter((o) => o.subscriptionStatus === 'ACTIVE')
      .map((o) => o.clientId)
      .filter((id) => this.clientById().has(id))
      .sort((a, b) => this.nameOf(a).localeCompare(this.nameOf(b), 'es')),
  );

  /** Quick groups: at risk, each plan and without the last check-in. Only the ones with someone. */
  readonly groups = computed<RecipientGroup[]>(() => {
    const known = this.clientById();
    const rows = this.overview().filter((o) => known.has(o.clientId));
    const active = rows.filter((o) => o.subscriptionStatus === 'ACTIVE');
    const out: RecipientGroup[] = [
      { key: 'risk', label: 'En riesgo', short: 'En riesgo', icon: 'warning_amber', ids: rows.filter((o) => o.risk).map((o) => o.clientId) },
    ];
    const plans = new Map<string, number[]>();
    for (const o of active) {
      if (!o.planName) continue;
      plans.set(o.planName, [...(plans.get(o.planName) ?? []), o.clientId]);
    }
    [...plans.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'es'))
      .forEach(([name, ids]) => out.push({ key: `plan:${name}`, label: `Plan ${name}`, short: name, icon: 'workspace_premium', ids }));
    out.push({
      key: 'nofollow',
      label: 'Sin seguimiento',
      short: 'Sin seguim.',
      icon: 'event_busy',
      ids: rows.filter((o) => o.reviewState === 'OVERDUE').map((o) => o.clientId),
    });
    return out.filter((g) => g.ids.length > 0);
  });

  readonly recipients = computed<number[]>(() =>
    this.toMode() === 'all' ? this.activeIds() : [...this.selectedIds()].filter((id) => this.clientById().has(id)),
  );
  readonly recipientCount = computed(() => this.recipients().length);

  readonly suggestions = computed(() => {
    const q = this.normalize(this.search());
    const chosen = this.selectedIds();
    return this.sortedClients()
      .filter((c) => !chosen.has(c.id))
      .filter((c) => !q || this.normalize(`${this.fullName(c)} ${c.email ?? ''}`).includes(q))
      .slice(0, 8);
  });

  // Preview of the e-mail being written, for one recipient at a time.
  readonly previewFor = signal<number | null>(null);
  readonly previewTabs = computed(() => {
    const ids = this.recipients().slice(0, 3);
    const first = ids.map((id) => this.clientById().get(id)?.firstName?.trim() || '?');
    return ids.map((id, i) => {
      const c = this.clientById().get(id);
      const twin = first.filter((f) => f === first[i]).length > 1;
      return { id, label: twin && c?.lastName ? `${first[i]} ${c.lastName[0]}.` : first[i] };
    });
  });
  readonly previewMore = computed(() => Math.max(0, this.recipientCount() - 3));
  readonly previewClient = computed(() => {
    const ids = this.recipients();
    const want = this.previewFor();
    return want !== null && ids.includes(want) ? want : (ids[0] ?? null);
  });
  readonly preview = signal<EmailPreview | null>(null);
  readonly previewLoading = signal(false);
  readonly previewFailed = signal(false);
  readonly previewHtml = computed<SafeHtml | null>(() => {
    const p = this.preview();
    // Same as the outbox: only inside <iframe sandbox="">.
    return p ? this.sanitizer.bypassSecurityTrustHtml(this.framed(p.htmlBody, 0.8)) : null;
  });

  constructor() {
    this.clientService.findAll().subscribe({
      next: (c) => this.clients.set(c),
      error: () => this.clients.set([]),
    });
    this.clientService.overview().subscribe({
      next: (o) => this.overview.set(o),
      error: () => this.overview.set([]),
    });
    this.emailService.mode().subscribe({ next: (m) => this.mode.set(m.mode), error: () => this.mode.set(null) });
    this.load();

    // "Email a clientes" from "Hoy" or the client list opens the new email straight away; the list sends the
    // clients it was showing as recipients (?para=1,2,3).
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    if (q.has('nuevo')) {
      const ids = (q.get('para') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
      this.openCompose(ids.length ? ids : undefined);
    }

    // The preview is asked to the server (same template as the real e-mail), a moment after typing stops.
    const request = computed(() =>
      this.composing() && this.previewClient() !== null
        ? { clientId: this.previewClient()!, subject: this.subject(), body: this.body() }
        : null,
    );
    toObservable(request)
      .pipe(
        debounceTime(350),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        switchMap((r) => {
          if (!r) return of({ r, p: null as EmailPreview | null, failed: false });
          this.previewLoading.set(true);
          return this.emailService.preview(r.clientId, r.subject, r.body).pipe(
            map((p) => ({ r, p: p as EmailPreview | null, failed: false })),
            catchError(() => of({ r, p: null as EmailPreview | null, failed: true })),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ p, failed }) => {
        this.previewLoading.set(false);
        this.previewFailed.set(failed);
        this.preview.set(p);
      });

    // A group keeps its members up to date while the client data arrives.
    effect(() => {
      const key = this.group();
      if (this.toMode() !== 'group' || !key) return;
      const g = this.groups().find((x) => x.key === key);
      if (g && !this.selectedIds().size) this.selectedIds.set(new Set(g.ids));
    });
  }

  load(): void {
    this.loading.set(true);
    this.error.set(false);
    this.emailService.findAll(this.clientFilter()).subscribe({
      next: (e) => {
        this.emails.set(e);
        this.loading.set(false);
        // Wide screens show the first one next to the list; phones open it when tapped.
        const keep = e.some((m) => m.id === this.selectedId());
        if (!keep) this.selectedId.set(this.isWide() ? (this.filtered()[0]?.id ?? null) : null);
      },
      error: () => {
        this.error.set(true);
        this.loading.set(false);
      },
    });
  }

  /** The e-mail a bit smaller inside its frame, like a mail app (its own html is not changed). */
  private framed(html: string, zoom: number): string {
    return `<style>html{zoom:${zoom}}</style>${html}`;
  }

  /** On phones the e-mail or the new email replace the outbox: start at their top. */
  private showPane(selector: string): void {
    if (this.isWide()) return;
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector(selector) as HTMLElement | null;
      el?.scrollIntoView({ block: 'start' });
      (el?.querySelector('.back, h2') as HTMLElement | null)?.focus?.();
    });
  }

  private isWide(): boolean {
    try {
      return window.matchMedia('(min-width: 900px)').matches;
    } catch {
      return false;
    }
  }

  setClient(value: number | string | null): void {
    const id = Number(value);
    this.clientFilter.set(id > 0 ? id : null);
    this.load();
  }

  setType(t: TypeGroup): void {
    this.typeFilter.set(this.typeFilter() === t && t !== 'all' ? 'all' : t);
  }

  open(e: EmailMessage): void {
    this.selectedId.set(e.id);
    if (this.composing() && !this.isWide()) this.composing.set(false);
    this.showPane('.pane');
  }

  fullName(c: Client): string {
    return `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
  }

  nameOf(id: number): string {
    const c = this.clientById().get(id);
    return c ? this.fullName(c) : '';
  }

  initials(id: number): string {
    const c = this.clientById().get(id);
    return `${(c?.firstName || '?')[0]}${(c?.lastName || '')[0] ?? ''}`.toUpperCase();
  }

  tone(id: number): string {
    return TONES[Math.abs(id) % TONES.length];
  }

  private normalize(s: string): string {
    return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  }

  statusClass(s: EmailStatus): string {
    return { QUEUED: 'info', TEST_CAPTURED: 'violet', SENT: 'success', FAILED: 'danger' }[s];
  }

  typeIcon(t: EmailType): string {
    const icons: Record<EmailType, string> = {
      WELCOME: 'waving_hand',
      PASSWORD_RESET: 'key',
      PAYMENT_DUE: 'request_quote',
      PAYMENT_RECEIPT: 'receipt_long',
      SUBSCRIPTION: 'card_membership',
      REPORT_FEEDBACK: 'rate_review',
      REVIEW_REMINDER: 'event',
      CUSTOM: 'edit_note',
      LEAD_RECEIVED: 'mark_email_read',
      LEAD_NOTIFICATION: 'person_add',
      QUESTIONNAIRE_INVITE: 'assignment',
      LEAD_REJECTED: 'block',
      ACCOUNT_ACTIVATION: 'how_to_reg',
    };
    return icons[t];
  }

  typeTone(t: EmailType): string {
    const tones: Partial<Record<EmailType, string>> = {
      REPORT_FEEDBACK: 'brand',
      CUSTOM: 'info',
      ACCOUNT_ACTIVATION: 'success',
      WELCOME: 'success',
      PAYMENT_DUE: 'warning',
      SUBSCRIPTION: 'violet',
      LEAD_RECEIVED: 'violet',
      LEAD_NOTIFICATION: 'violet',
      QUESTIONNAIRE_INVITE: 'violet',
    };
    return tones[t] ?? 'gray';
  }

  /** "hoy 09:00", "ayer 19:32", "6 oct" (and the year when it isn't this one). */
  when(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 86_400_000);
    const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (diff === 0) return `hoy ${time}`;
    if (diff === 1) return `ayer ${time}`;
    const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('es-ES', opts).replace('.', '');
  }

  canRetry(e: EmailMessage): boolean {
    return e.status === 'FAILED' && !HIDDEN_MARKS.some((m) => (e.htmlBody ?? '').includes(m));
  }

  retry(e: EmailMessage, ev?: Event): void {
    ev?.stopPropagation();
    if (this.retrying()) return;
    this.retrying.set(e.id);
    this.emailService.retry(e.id).subscribe({
      next: () => {
        this.retrying.set(null);
        this.notify.success(this.testMode() ? 'Email generado de nuevo (modo prueba)' : 'Email reenviado');
        this.load();
      },
      error: (err) => {
        this.retrying.set(null);
        this.notify.error(err, 'No se pudo reenviar el email.');
        this.load();
      },
    });
  }

  // ── Compose ───────────────────────────────────────────────────────────
  /** @param recipients clients to send it to (replaces the ones of a recovered draft). */
  openCompose(recipients?: number[]): void {
    if (this.composing() && !recipients) return;
    this.subject.set('');
    this.body.set('');
    this.search.set('');
    this.toMode.set('pick');
    this.group.set(null);
    this.selectedIds.set(new Set());
    this.composeError.set(null);
    this.previewFor.set(null);
    this.draftSaved.set(false);
    const d = draftStore.load<ComposeDraft>('email-compose');
    if (d) {
      this.subject.set(d.value.subject ?? '');
      this.body.set(d.value.body ?? '');
      this.toMode.set(d.value.mode ?? (d.value.allActive ? 'all' : 'pick'));
      this.group.set(d.value.group ?? null);
      this.selectedIds.set(new Set(d.value.ids ?? []));
      this.draftSaved.set(true);
    }
    this.draftAt.set(d?.savedAt ?? null);
    if (recipients) {
      this.toMode.set('pick');
      this.group.set(null);
      this.selectedIds.set(new Set(recipients));
    }
    this.composing.set(true);
    this.showPane('.composer');
  }

  closeCompose(): void {
    this.composing.set(false);
    this.suggestOpen.set(false);
  }

  /** Keeps the email being written (closing the page by mistake doesn't lose it). */
  saveComposeDraft(): void {
    if (!this.composing()) return;
    if (!this.subject().trim() && !this.body().trim()) {
      draftStore.clear('email-compose');
      this.draftSaved.set(false);
      return;
    }
    const ok = draftStore.save<ComposeDraft>('email-compose', {
      subject: this.subject(),
      body: this.body(),
      mode: this.toMode(),
      group: this.group(),
      allActive: this.toMode() === 'all',
      ids: [...this.selectedIds()],
    });
    this.draftSaved.set(ok);
  }

  discardComposeDraft(): void {
    draftStore.clear('email-compose');
    this.draftAt.set(null);
    this.draftSaved.set(false);
    this.subject.set('');
    this.body.set('');
    this.toMode.set('pick');
    this.group.set(null);
    this.selectedIds.set(new Set());
  }

  setSubject(v: string): void {
    this.subject.set(v);
    this.saveComposeDraft();
  }

  setBody(v: string): void {
    this.body.set(v);
    this.saveComposeDraft();
  }

  setMode(m: ToMode): void {
    if (this.toMode() === m) return;
    this.toMode.set(m);
    if (m === 'group') {
      const g = this.groups().find((x) => x.key === this.group()) ?? this.groups()[0];
      this.group.set(g?.key ?? null);
      this.selectedIds.set(new Set(g?.ids ?? []));
    } else {
      this.group.set(null);
    }
    this.composeError.set(null);
    this.saveComposeDraft();
  }

  /** Arrow keys move through a radio group (the "Para" and preview selectors). */
  radioKeys(ev: KeyboardEvent, values: string[], current: string, pick: (v: string) => void): void {
    const i = values.indexOf(current);
    let next = -1;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') next = (i + 1) % values.length;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') next = (i - 1 + values.length) % values.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = values.length - 1;
    if (next < 0) return;
    ev.preventDefault();
    pick(values[next]);
    const group = (ev.currentTarget as HTMLElement).closest('[role="radiogroup"]');
    (group?.querySelectorAll<HTMLElement>('[role="radio"]')[next])?.focus();
  }

  readonly modeValues: ToMode[] = ['all', 'pick', 'group'];
  pickMode = (v: string) => this.setMode(v as ToMode);
  pickPreview = (v: string) => this.previewFor.set(Number(v));
  previewValues = computed(() => this.previewTabs().map((t) => String(t.id)));

  chooseGroup(g: RecipientGroup): void {
    this.group.set(g.key);
    this.selectedIds.set(new Set(g.ids));
    this.saveComposeDraft();
  }

  /** "Rápidos": adds the group to the ones already picked. */
  addGroup(g: RecipientGroup): void {
    this.selectedIds.update((s) => new Set([...s, ...g.ids]));
    this.saveComposeDraft();
  }

  isSelected(id: number): boolean {
    return this.selectedIds().has(id);
  }

  addRecipient(id: number): void {
    this.selectedIds.update((s) => new Set([...s, id]));
    this.search.set('');
    this.activeSuggestion.set(0);
    this.saveComposeDraft();
  }

  removeRecipient(id: number): void {
    this.selectedIds.update((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    this.saveComposeDraft();
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
    this.saveComposeDraft();
  }

  onSearch(v: string): void {
    this.search.set(v);
    this.activeSuggestion.set(0);
    this.suggestOpen.set(true);
  }

  searchKeys(ev: KeyboardEvent): void {
    const list = this.suggestions();
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.suggestOpen.set(true);
      this.activeSuggestion.set(Math.min(list.length - 1, this.activeSuggestion() + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.activeSuggestion.set(Math.max(0, this.activeSuggestion() - 1));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const c = list[this.activeSuggestion()];
      if (this.suggestOpen() && c) this.addRecipient(c.id);
    } else if (ev.key === 'Escape') {
      this.suggestOpen.set(false);
    } else if (ev.key === 'Backspace' && !this.search()) {
      const last = [...this.selectedIds()].pop();
      if (last !== undefined) this.removeRecipient(last);
    }
  }

  closeSuggestions(): void {
    // Lets a click on a suggestion land first.
    setTimeout(() => this.suggestOpen.set(false), 150);
  }

  /** Inserts a variable where the cursor is in the message. */
  insertVariable(token: string): void {
    const el = this.bodyField()?.nativeElement;
    const value = this.body();
    const start = el ? el.selectionStart : value.length;
    const end = el ? el.selectionEnd : value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    this.setBody(next);
    if (el) {
      el.value = next;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }
  }

  send(): void {
    const subject = this.subject().trim();
    const body = this.body().trim();
    const all = this.toMode() === 'all';
    const ids = this.recipients();
    if (!all && ids.length === 0) return this.composeError.set('Elige al menos un destinatario.');
    if (!subject) return this.composeError.set('El asunto es obligatorio.');
    if (!body) return this.composeError.set('Escribe el mensaje.');
    this.composeError.set(null);
    this.sending.set(true);
    this.emailService.send({ clientIds: all ? [] : ids, allActiveClients: all, subject, body }).subscribe({
      next: (res) => {
        this.sending.set(false);
        this.discardComposeDraft();
        this.composing.set(false);
        const n = res.length;
        this.notify.success(
          this.testMode()
            ? `${n} ${n === 1 ? 'email guardado' : 'emails guardados'} sin enviar (modo prueba)`
            : `${n} ${n === 1 ? 'email enviado' : 'emails enviados'}`,
        );
        this.selectedId.set(res[0]?.id ?? this.selectedId());
        this.load();
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(err, 'No se pudieron generar los emails.');
      },
    });
  }
}
