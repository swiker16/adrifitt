import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, filter, interval, switchMap } from 'rxjs';
import { MessageService } from '../../../core/services/message.service';
import { MessageStreamService } from '../../../core/services/message-stream.service';
import { ClientService } from '../../../core/services/client.service';
import { lastSeenLabel } from '../../../shared/utils/last-seen';
import { NotifyService } from '../../../core/services/notify.service';
import { ChatContext, ChatMessage, Conversation, ConversationSummary } from '../../../shared/models/message.model';
import { BILLING_PERIOD_SUFFIX } from '../../../shared/models/plan.model';
import { drafts as draftStore } from '../../../shared/utils/drafts';
import {
  DEFAULT_REPLIES,
  LABEL_MAX,
  QuickReply,
  TEXT_MAX,
  canAddMore,
  insertReply,
  loadCustomReplies,
  saveCustomReplies,
} from './quick-replies';

interface ChatItem {
  m: ChatMessage;
  mine: boolean;
  /** Time (and, for his own, Entregado / Leído) under the last message of a run. */
  meta: boolean;
}

interface DayGroup {
  day: string;
  items: ChatItem[];
}

type InboxFilter = 'all' | 'unread' | 'priority';

/** Avatar colours (by client id) from the theme's tones. */
const TONES = 6;

@Component({
  selector: 'app-trainer-messages',
  imports: [DatePipe, FormsModule, MatIconModule, RouterLink],
  templateUrl: './trainer-messages.html',
  styleUrl: './trainer-messages.scss',
  host: {
    '(document:visibilitychange)': 'onVisibility()',
    '(document:keydown.escape)': 'onEscape()',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class TrainerMessages {
  private readonly messageService = inject(MessageService);
  private readonly clientService = inject(ClientService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly stream = inject(MessageStreamService);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  private readonly ctxClose = viewChild<ElementRef<HTMLButtonElement>>('ctxClose');
  private readonly ctxBtn = viewChild<ElementRef<HTMLButtonElement>>('ctxBtn');

  readonly conversations = signal<ConversationSummary[]>([]);
  readonly listLoading = signal(true);
  readonly listError = signal(false);
  readonly search = signal('');
  readonly inboxFilter = signal<InboxFilter>('all');

  readonly selectedId = signal<number | null>(null);
  readonly conversation = signal<Conversation | null>(null);
  readonly chatLoading = signal(false);
  readonly chatError = signal(false);

  readonly draft = signal('');
  readonly sending = signal(false);
  readonly textMax = TEXT_MAX;

  // ── Side panel (context of the client) ──
  readonly context = signal<ChatContext | null>(null);
  readonly contextLoading = signal(false);
  readonly contextError = signal(false);
  /** Below 1280 px the panel is hidden behind a button. */
  readonly contextOpen = signal(false);
  readonly noteEditing = signal(false);
  readonly noteDraft = signal('');
  readonly noteSaving = signal(false);

  // ── Menus and quick replies ──
  readonly menuOpen = signal(false);
  readonly repliesOpen = signal(false);
  readonly customReplies = signal<QuickReply[]>(loadCustomReplies());
  readonly replies = computed(() => [...DEFAULT_REPLIES, ...this.customReplies()]);
  readonly newLabel = signal('');
  readonly newText = signal('');
  readonly labelMax = LABEL_MAX;
  readonly canAddReply = computed(() => canAddMore(this.customReplies()));

  private lastMessageCount = 0;
  /** Asks again for the inbox (order, previews, unread) a moment after real-time changes. */
  private readonly listChanged = new Subject<void>();
  /** Ticks every 30 s for «Última vez hace X». */
  private readonly now = signal(Date.now());

  /** The open client is writing. */
  readonly clientTyping = computed(() => {
    const id = this.selectedId();
    return id !== null && this.stream.typing().has(`client:${id}`);
  });

  /** Header status of the open conversation: «Escribiendo…», «En línea» or «Última vez hace X». */
  readonly presence = computed<{ on: boolean; text: string | null }>(() => {
    const id = this.selectedId();
    if (id === null) return { on: false, text: null };
    if (this.clientTyping()) return { on: true, text: 'Escribiendo…' };
    if (this.isOnline(id)) return { on: true, text: 'En línea' };
    const seen = this.stream.lastSeen().get(`client:${id}`) ?? this.conversation()?.clientLastSeenAt
      ?? this.selectedSummary()?.lastSeenAt;
    return { on: false, text: lastSeenLabel(seen, this.now()) };
  });

  /** Real-time indicator of the header. */
  readonly liveState = computed<{ on: boolean; text: string }>(() => {
    switch (this.stream.state()) {
      case 'live':
        return { on: true, text: 'Conectado en tiempo real' };
      case 'unsupported':
        return { on: false, text: 'Se actualiza cada 10 s' };
      case 'connecting':
        return { on: false, text: 'Conectando…' };
      default:
        return { on: false, text: 'Reconectando…' };
    }
  });

  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const f = this.inboxFilter();
    return this.conversations().filter(
      (c) =>
        (!q || c.clientName.toLowerCase().includes(q)) &&
        (f === 'all' || (f === 'unread' ? c.unreadCount > 0 : c.prioritySupport)),
    );
  });

  readonly selectedSummary = computed(() => this.conversations().find((c) => c.clientId === this.selectedId()) ?? null);
  readonly selectedName = computed(() => this.conversation()?.clientName ?? this.selectedSummary()?.clientName ?? '');
  readonly firstName = computed(() => this.selectedName().split(' ')[0] ?? '');

  readonly totalUnread = computed(() => this.conversations().reduce((s, c) => s + c.unreadCount, 0));
  readonly unreadConversations = computed(() => this.conversations().filter((c) => c.unreadCount > 0).length);
  readonly withChat = computed(() => this.conversations().filter((c) => c.messagingEnabled).length);
  readonly priorityCount = computed(() => this.conversations().filter((c) => c.prioritySupport).length);

  readonly canWrite = computed(() => !!this.conversation()?.messagingEnabled);

  readonly groups = computed<DayGroup[]>(() => {
    const msgs = this.conversation()?.messages ?? [];
    const groups: DayGroup[] = [];
    msgs.forEach((m, i) => {
      const day = this.localDay(m.createdAt);
      let g = groups[groups.length - 1];
      if (!g || g.day !== day) {
        g = { day, items: [] };
        groups.push(g);
      }
      const next = msgs[i + 1];
      const lastOfRun =
        !next ||
        next.senderRole !== m.senderRole ||
        this.localDay(next.createdAt) !== day ||
        Date.parse(next.createdAt) - Date.parse(m.createdAt) > 5 * 60_000;
      g.items.push({ m, mine: m.senderRole === 'TRAINER', meta: lastOfRun });
    });
    return groups;
  });

  constructor() {
    // The message being written to each client survives leaving the chat.
    effect(() => {
      const id = this.selectedId();
      const text = this.draft();
      if (id === null) return;
      const all = draftStore.load<Record<number, string>>('chat-trainer')?.value ?? {};
      if ((all[id] ?? '') === text) return;
      if (text.trim()) all[id] = text;
      else delete all[id];
      if (Object.keys(all).length) draftStore.save('chat-trainer', all);
      else draftStore.clear('chat-trainer');
    });
    this.loadConversations();

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = Number(params.get('clientId'));
      if (id && id !== this.selectedId()) this.open(id, false);
      else if (!id && this.selectedId() !== null) this.close();
    });

    // Real time (MessageStreamService); without it (connection lost, old browser) every 10 s as before.
    interval(10000)
      .pipe(
        filter(() => !this.stream.live()),
        takeUntilDestroyed()
      )
      .subscribe(() => this.reloadAll());
    this.stream.connected$.pipe(takeUntilDestroyed()).subscribe(() => this.reloadAll());
    this.stream.messages$.pipe(takeUntilDestroyed()).subscribe((m) => {
      if (m.clientId === this.selectedId()) {
        this.conversation.update((c) => (c && !c.messages.some((x) => x.id === m.id) ? { ...c, messages: [...c.messages, m] } : c));
        if (m.senderRole === 'CLIENT') this.markReadIfSeen(m.clientId);
      }
      this.listChanged.next();
    });
    this.stream.reads$.pipe(takeUntilDestroyed()).subscribe((r) => {
      if (r.clientId === this.selectedId()) {
        const from = r.by === 'CLIENT' ? 'TRAINER' : 'CLIENT';
        this.conversation.update((c) =>
          c
            ? {
                ...c,
                messages: c.messages.map((m) =>
                  m.senderRole === from && !m.readAt && Date.parse(m.createdAt) <= Date.parse(r.readAt) ? { ...m, readAt: r.readAt } : m,
                ),
              }
            : c,
        );
      }
      if (r.by === 'TRAINER') {
        this.conversations.update((list) => list.map((c) => (c.clientId === r.clientId ? { ...c, unreadCount: 0 } : c)));
      }
    });
    this.listChanged
      .pipe(
        debounceTime(300),
        switchMap(() => this.messageService.conversations().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed(),
      )
      .subscribe((list) => this.conversations.set(list));
    interval(30000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(Date.now()));

    // Auto-scroll to the bottom when new messages arrive (and when the "escribiendo…" bubble shows).
    effect(() => {
      const count = (this.conversation()?.messages.length ?? 0) + (this.clientTyping() ? 1 : 0);
      const el = this.scroller()?.nativeElement;
      if (!el) return;
      if (count !== this.lastMessageCount) {
        this.lastMessageCount = count;
        setTimeout(() => (el.scrollTop = el.scrollHeight));
      }
    });
  }

  // ── Inbox ───────────────────────────────────────────────────────────────

  loadConversations(silent = false): void {
    if (!silent) this.listLoading.set(true);
    this.messageService
      .conversations()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.conversations.set(list);
          this.listLoading.set(false);
          this.listError.set(false);
        },
        error: () => {
          this.listLoading.set(false);
          if (!silent) this.listError.set(true);
        },
      });
  }

  setFilter(f: InboxFilter): void {
    this.inboxFilter.set(f);
  }

  open(clientId: number, updateUrl = true): void {
    if (clientId === this.selectedId() && this.conversation()) return;
    this.selectedId.set(clientId);
    this.conversation.set(null);
    this.lastMessageCount = 0;
    this.closeMenus();
    this.contextOpen.set(false);
    this.noteEditing.set(false);
    this.draft.set(draftStore.load<Record<number, string>>('chat-trainer')?.value?.[clientId] ?? '');
    this.loadConversation(clientId, false);
    this.loadContext(clientId);
    if (updateUrl) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { clientId }, replaceUrl: true });
    }
  }

  back(): void {
    this.close();
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  private close(): void {
    this.selectedId.set(null);
    this.conversation.set(null);
    this.context.set(null);
    this.contextOpen.set(false);
    this.closeMenus();
  }

  private loadConversation(clientId: number, silent: boolean): void {
    if (!silent) {
      this.chatLoading.set(true);
      this.chatError.set(false);
    }
    this.messageService
      .conversation(clientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (conv) => {
          if (this.selectedId() !== clientId) return;
          const hasUnread = conv.messages.some((m) => m.senderRole === 'CLIENT' && !m.readAt);
          this.conversation.set(conv);
          this.chatLoading.set(false);
          this.chatError.set(false);
          if (hasUnread) this.markReadIfSeen(clientId);
        },
        error: (err) => {
          if (this.selectedId() !== clientId) return;
          this.chatLoading.set(false);
          if (!silent) {
            this.chatError.set(true);
            this.notify.error(err, 'No se pudo cargar la conversación.');
          }
        },
      });
  }

  retryConversation(): void {
    const id = this.selectedId();
    if (id === null) return;
    this.loadConversation(id, false);
    if (!this.context()) this.loadContext(id);
  }

  private reloadAll(): void {
    this.loadConversations(true);
    const id = this.selectedId();
    if (id) this.loadConversation(id, true);
  }

  /** Online now: the stream knows while it is live; otherwise what the pages loaded. */
  isOnline(clientId: number): boolean {
    if (this.stream.live()) return this.stream.online().has(`client:${clientId}`);
    if (this.selectedId() === clientId && this.conversation()) return !!this.conversation()!.clientOnline;
    return !!this.conversations().find((c) => c.clientId === clientId)?.online;
  }

  isTyping(clientId: number): boolean {
    return this.stream.typing().has(`client:${clientId}`);
  }

  /** Read only when the conversation is really in front of the trainer. */
  private markReadIfSeen(clientId: number): void {
    if (document.visibilityState === 'visible') this.markRead(clientId);
  }

  onVisibility(): void {
    const conv = this.conversation();
    if (document.visibilityState === 'visible' && conv && conv.messages.some((m) => m.senderRole === 'CLIENT' && !m.readAt)) {
      this.markRead(conv.clientId);
    }
  }

  private markRead(clientId: number): void {
    this.messageService.markClientRead(clientId).subscribe({
      next: () =>
        this.conversations.update((list) => list.map((c) => (c.clientId === clientId ? { ...c, unreadCount: 0 } : c))),
      error: () => {},
    });
  }

  // ── Composer ────────────────────────────────────────────────────────────

  onDraft(text: string): void {
    this.draft.set(text);
    const id = this.selectedId();
    if (id !== null && this.conversation()?.messagingEnabled) this.stream.notifyTyping(id, text);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  send(): void {
    const clientId = this.selectedId();
    const content = this.draft().trim();
    const conv = this.conversation();
    if (!clientId || !content || this.sending() || !conv?.messagingEnabled) return;
    this.sending.set(true);
    this.messageService.sendToClient(clientId, content).subscribe({
      next: (msg) => {
        this.sending.set(false);
        this.draft.set('');
        this.stream.sent(clientId);
        // The stream may have brought it already.
        this.conversation.update((c) => (c && !c.messages.some((x) => x.id === msg.id) ? { ...c, messages: [...c.messages, msg] } : c));
        this.conversations.update((list) =>
          list.map((c) =>
            c.clientId === clientId
              ? { ...c, lastMessage: msg.content, lastMessageFrom: 'TRAINER', lastMessageAt: msg.createdAt }
              : c,
          ),
        );
        setTimeout(() => this.field()?.nativeElement.focus());
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(err, 'No se pudo enviar el mensaje.');
      },
    });
  }

  /** Puts a quick reply (or the greeting) in the message box, ready to edit or send. */
  useReply(text: string): void {
    if (!this.canWrite()) return;
    this.onDraft(insertReply(this.draft(), text));
    this.focusField();
  }

  greet(): void {
    this.useReply(`¡Hola, ${this.firstName()}! `);
  }

  private focusField(): void {
    setTimeout(() => {
      const el = this.field()?.nativeElement;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }

  toggleReplies(): void {
    const open = !this.repliesOpen();
    this.closeMenus();
    this.repliesOpen.set(open);
  }

  addReply(): void {
    const label = this.newLabel().trim().slice(0, LABEL_MAX);
    const text = this.newText().trim().slice(0, TEXT_MAX);
    if (!label || !text || !this.canAddReply()) return;
    const next = [...this.customReplies(), { id: `c${Date.now().toString(36)}`, label, text, custom: true }];
    if (!saveCustomReplies(next)) {
      this.notify.error('No se pudo guardar en este dispositivo.');
      return;
    }
    this.customReplies.set(next);
    this.newLabel.set('');
    this.newText.set('');
    this.notify.success('Respuesta rápida guardada.');
  }

  removeReply(id: string): void {
    const next = this.customReplies().filter((r) => r.id !== id);
    if (saveCustomReplies(next)) this.customReplies.set(next);
  }

  // ── Side panel ──────────────────────────────────────────────────────────

  private loadContext(clientId: number): void {
    this.context.set(null);
    this.contextLoading.set(true);
    this.contextError.set(false);
    this.messageService
      .context(clientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ctx) => {
          if (this.selectedId() !== clientId) return;
          this.context.set(ctx);
          this.contextLoading.set(false);
        },
        error: () => {
          if (this.selectedId() !== clientId) return;
          this.contextLoading.set(false);
          this.contextError.set(true);
        },
      });
  }

  reloadContext(): void {
    const id = this.selectedId();
    if (id !== null) this.loadContext(id);
  }

  toggleContext(): void {
    const open = !this.contextOpen();
    this.closeMenus();
    this.contextOpen.set(open);
    if (open) setTimeout(() => this.ctxClose()?.nativeElement.focus());
  }

  /** Closes the drawer and gives the focus back to its button. */
  closeContext(): void {
    this.contextOpen.set(false);
    const btn = this.ctxBtn()?.nativeElement;
    if (btn && btn.offsetParent !== null) btn.focus();
  }

  editNote(): void {
    this.noteDraft.set(this.context()?.notes ?? '');
    this.noteEditing.set(true);
    this.closeMenus();
    if (window.matchMedia('(max-width: 1279px)').matches) this.contextOpen.set(true);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLTextAreaElement>('#ctx-note')?.focus());
  }

  cancelNote(): void {
    this.noteEditing.set(false);
  }

  /** The note is part of the client's file: the update needs the rest of it, so it is read first. */
  saveNote(): void {
    const id = this.selectedId();
    if (id === null || this.noteSaving()) return;
    const notes = this.noteDraft().trim();
    this.noteSaving.set(true);
    this.clientService
      .findById(id)
      .pipe(
        switchMap((c) =>
          this.clientService.update(id, {
            firstName: c.firstName,
            lastName: c.lastName,
            phone: c.phone ?? undefined,
            birthDate: c.birthDate ?? undefined,
            objective: c.objective ?? undefined,
            notes,
          }),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (c) => {
          this.noteSaving.set(false);
          this.noteEditing.set(false);
          this.context.update((ctx) => (ctx && ctx.clientId === id ? { ...ctx, notes: c.notes ?? null } : ctx));
          this.notify.success('Nota privada guardada.');
        },
        error: (err) => {
          this.noteSaving.set(false);
          this.notify.error(err, 'No se pudo guardar la nota.');
        },
      });
  }

  // ── Menus ───────────────────────────────────────────────────────────────

  toggleMenu(): void {
    const open = !this.menuOpen();
    this.closeMenus();
    this.menuOpen.set(open);
  }

  closeMenus(): void {
    this.menuOpen.set(false);
    this.repliesOpen.set(false);
  }

  onEscape(): void {
    if (this.menuOpen() || this.repliesOpen()) this.closeMenus();
    else if (this.noteEditing()) this.noteEditing.set(false);
    else if (this.contextOpen()) this.closeContext();
  }

  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('.pop-wrap') || !this.host.nativeElement.contains(target)) this.closeMenus();
  }

  // ── Formatting ──────────────────────────────────────────────────────────

  initials(name: string): string {
    return name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }

  tone(clientId: number): string {
    return `t${Math.abs(clientId) % TONES}`;
  }

  /** «10:43» today, «ayer», or «6 oct». */
  listTime(iso: string): string {
    const d = new Date(iso);
    const days = this.daysAgo(d);
    if (days === 0) return d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (days === 1) return 'ayer';
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  }

  dayLabel(day: string): string {
    const d = new Date(day + 'T00:00:00');
    const days = this.daysAgo(d);
    if (days === 0) return 'Hoy';
    if (days === 1) return 'Ayer';
    const label = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  planLabel(ctx: ChatContext): string {
    if (!ctx.planName || ctx.subscriptionStatus === 'CANCELLED') return 'Sin plan';
    const price = ctx.price !== null && ctx.billingPeriod
      ? ` · ${this.number(ctx.price, 0, 2)} €${BILLING_PERIOD_SUFFIX[ctx.billingPeriod]}`
      : '';
    return `${ctx.planName}${price}${ctx.subscriptionStatus === 'PAUSED' ? ' (pausada)' : ''}`;
  }

  workoutLabel(ctx: ChatContext): string {
    if (!ctx.lastWorkoutOn) return 'Sin registrar';
    const d = new Date(ctx.lastWorkoutOn + 'T00:00:00');
    const days = this.daysAgo(d);
    const when = days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : this.shortDate(d);
    return ctx.lastWorkoutName ? `${when} · ${ctx.lastWorkoutName}` : when;
  }

  reviewLabel(ctx: ChatContext): string {
    if (!ctx.nextReviewDate) return '—';
    const d = new Date(ctx.nextReviewDate + 'T00:00:00');
    const label = d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  adherenceTone(ctx: ChatContext): string {
    const p = ctx.adherencePercent;
    if (p === null) return '';
    return p >= 80 ? 'good' : p >= 50 ? 'mid' : 'low';
  }

  adherenceHint(ctx: ChatContext): string {
    if (ctx.adherencePercent === null) return 'Aún no hay semanas que contar';
    return `${ctx.reportedWeeks} de ${ctx.adherenceWeeks} semanas con seguimiento (últimas 8 semanas)`;
  }

  reportLine(ctx: ChatContext): string {
    const r = ctx.lastReport;
    if (!r) return '';
    const parts = [this.shortDate(new Date(r.createdAt))];
    if (r.weight !== null) {
      let w = `${this.number(r.weight, 1, 1)} kg`;
      if (r.weightChange !== null) {
        const sign = r.weightChange > 0 ? '+' : r.weightChange < 0 ? '−' : '±';
        w += ` (${sign}${this.number(Math.abs(r.weightChange), 1, 1)})`;
      }
      parts.push(w);
    }
    if (r.comments?.trim()) parts.push(`«${r.comments.trim()}»`);
    return parts.join(' · ');
  }

  private shortDate(d: Date): string {
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');
  }

  private number(n: number, min: number, max: number): string {
    return n.toLocaleString('es-ES', { minimumFractionDigits: min, maximumFractionDigits: max });
  }

  private daysAgo(d: Date): number {
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const t = new Date();
    const b = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    return Math.round((b - a) / 86_400_000);
  }

  private localDay(iso: string): string {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}
