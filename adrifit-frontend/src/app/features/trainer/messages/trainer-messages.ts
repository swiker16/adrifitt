import { Component, DestroyRef, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, filter, interval, switchMap } from 'rxjs';
import { MessageService } from '../../../core/services/message.service';
import { MessageStreamService } from '../../../core/services/message-stream.service';
import { lastSeenLabel } from '../../../shared/utils/last-seen';
import { NotifyService } from '../../../core/services/notify.service';
import { ChatMessage, Conversation, ConversationSummary } from '../../../shared/models/message.model';

import { drafts as draftStore } from '../../../shared/utils/drafts';
interface DayGroup {
  day: string;
  messages: ChatMessage[];
}

@Component({
  selector: 'app-trainer-messages',
  imports: [DatePipe, FormsModule, MatIconModule, RouterLink],
  templateUrl: './trainer-messages.html',
  styleUrl: './trainer-messages.scss',
  host: { '(document:visibilitychange)': 'onVisibility()' },
})
export class TrainerMessages {
  private readonly messageService = inject(MessageService);
  private readonly notify = inject(NotifyService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly stream = inject(MessageStreamService);

  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly conversations = signal<ConversationSummary[]>([]);
  readonly listLoading = signal(true);
  readonly listError = signal(false);
  readonly search = signal('');

  readonly selectedId = signal<number | null>(null);
  readonly conversation = signal<Conversation | null>(null);
  readonly chatLoading = signal(false);
  readonly chatError = signal(false);

  readonly draft = signal('');
  readonly sending = signal(false);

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

  /** Last message sent by the trainer in the open conversation (it says "Leído" / "Entregado"). */
  readonly lastMineId = computed(() => {
    const msgs = this.conversation()?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].senderRole === 'TRAINER') return msgs[i].id;
    return null;
  });

  readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const list = this.conversations();
    return q ? list.filter((c) => c.clientName.toLowerCase().includes(q)) : list;
  });

  readonly selectedSummary = computed(() => this.conversations().find((c) => c.clientId === this.selectedId()) ?? null);

  readonly totalUnread = computed(() => this.conversations().reduce((s, c) => s + c.unreadCount, 0));

  readonly groups = computed<DayGroup[]>(() => {
    const msgs = this.conversation()?.messages ?? [];
    const groups: DayGroup[] = [];
    for (const m of msgs) {
      const day = m.createdAt.substring(0, 10);
      const last = groups[groups.length - 1];
      if (last && last.day === day) last.messages.push(m);
      else groups.push({ day, messages: [m] });
    }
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

  open(clientId: number, updateUrl = true): void {
    this.selectedId.set(clientId);
    this.conversation.set(null);
    this.lastMessageCount = 0;
    this.draft.set(draftStore.load<Record<number, string>>('chat-trainer')?.value?.[clientId] ?? '');
    this.loadConversation(clientId, false);
    if (updateUrl) {
      this.router.navigate([], { relativeTo: this.route, queryParams: { clientId }, replaceUrl: true });
    }
  }

  back(): void {
    this.selectedId.set(null);
    this.conversation.set(null);
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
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
          if (hasUnread) this.markReadIfSeen(clientId);
        },
        error: (err) => {
          this.chatLoading.set(false);
          if (!silent) {
            this.chatError.set(true);
            this.notify.error(err, 'No se pudo cargar la conversación.');
          }
        },
      });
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

  onDraft(text: string): void {
    this.draft.set(text);
    const id = this.selectedId();
    if (id !== null && this.conversation()?.messagingEnabled) this.stream.notifyTyping(id, text);
  }

  private markRead(clientId: number): void {
    this.messageService.markClientRead(clientId).subscribe({
      next: () =>
        this.conversations.update((list) => list.map((c) => (c.clientId === clientId ? { ...c, unreadCount: 0 } : c))),
      error: () => {},
    });
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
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
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(err, 'No se pudo enviar el mensaje.');
      },
    });
  }

  initials(name: string): string {
    return name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase();
  }

  isToday(iso: string | null): boolean {
    if (!iso) return false;
    return new Date(iso).toDateString() === new Date().toDateString();
  }

  dayLabel(day: string): string {
    const d = new Date(day + 'T00:00:00');
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Hoy';
    if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
    return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
  }
}
