import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild, effect } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { EMPTY, catchError, filter, interval, switchMap } from 'rxjs';
import { MessageService } from '../../../core/services/message.service';
import { MessageStreamService } from '../../../core/services/message-stream.service';
import { NotifyService } from '../../../core/services/notify.service';
import { apiErrorMessage } from '../../../shared/utils/download';
import { lastSeenLabel } from '../../../shared/utils/last-seen';
import { ChatMessage, MyConversation } from '../../../shared/models/message.model';

import { drafts as draftStore } from '../../../shared/utils/drafts';

interface ChatItem {
  m: ChatMessage;
  mine: boolean;
  /** Time (and ticks for one's own) under the message: last of a run, or a minute later than the next. */
  meta: boolean;
  /** "Leído" / "Entregado" under the client's last message. */
  status: 'Leído' | 'Entregado' | null;
}

interface DayGroup {
  key: string;
  date: Date;
  items: ChatItem[];
}

/** Shortcuts above the text field: "Hecho" is sent as it is; photos and videos have their own pages. */
const DONE = '👍 Hecho';

/** Distance from the bottom (px) under which new messages scroll the chat down by themselves. */
const NEAR_BOTTOM = 140;

@Component({
  selector: 'app-client-messages',
  imports: [MatIconModule, DatePipe, FormsModule, RouterLink],
  templateUrl: './client-messages.html',
  styleUrl: './client-messages.scss',
  host: {
    '(document:keydown.escape)': 'closeMenus()',
    '(document:click)': 'onDocumentClick($event)',
    '(document:visibilitychange)': 'onVisibility()',
  },
})
export class ClientMessages {
  private readonly messageService = inject(MessageService);
  readonly stream = inject(MessageStreamService);
  private readonly notify = inject(NotifyService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly body = viewChild<ElementRef<HTMLElement>>('chatBody');

  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly conversation = signal<MyConversation | null>(null);
  readonly draft = signal('');
  readonly sending = signal(false);
  readonly menuOpen = signal(false);
  readonly addOpen = signal(false);
  /** New messages arrived while reading further up. */
  readonly unseenBelow = signal(false);
  /** Ticks every 30 s for «Última vez hace X». */
  private readonly now = signal(Date.now());

  readonly done = DONE;
  readonly enabled = computed(() => this.conversation()?.enabled ?? false);

  readonly trainerTyping = computed(() => this.stream.typing().has('trainer'));
  /** While the stream is live it knows; otherwise what the page loaded. */
  readonly trainerOnline = computed(() =>
    this.stream.live() ? this.stream.online().has('trainer') : !!this.conversation()?.trainerOnline
  );
  readonly statusText = computed(() => {
    if (this.trainerTyping()) return 'Escribiendo…';
    if (this.trainerOnline()) return 'En línea';
    const seen = this.stream.lastSeen().get('trainer') ?? this.conversation()?.trainerLastSeenAt;
    const plan = this.conversation()?.planName;
    return lastSeenLabel(seen, this.now()) ?? (plan ? `Plan ${plan}` : 'Tu entrenador');
  });

  readonly groups = computed<DayGroup[]>(() => {
    const msgs = this.conversation()?.messages ?? [];
    const lastMine = [...msgs].reverse().find((m) => m.senderRole === 'CLIENT');
    const out: DayGroup[] = [];
    msgs.forEach((m, i) => {
      const d = new Date(m.createdAt);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        g = { key, date: d, items: [] };
        out.push(g);
      }
      const next = msgs[i + 1];
      const nextDate = next ? new Date(next.createdAt) : null;
      const lastOfRun =
        !next ||
        next.senderRole !== m.senderRole ||
        !nextDate ||
        nextDate.toDateString() !== d.toDateString() ||
        nextDate.getHours() !== d.getHours() ||
        nextDate.getMinutes() !== d.getMinutes();
      const mine = m.senderRole === 'CLIENT';
      out[out.length - 1].items.push({
        m,
        mine,
        meta: lastOfRun || m === lastMine,
        status: m === lastMine ? (m.readAt ? 'Leído' : 'Entregado') : null,
      });
    });
    return out;
  });

  constructor() {
    // The message being written survives leaving the chat.
    this.draft.set(draftStore.load<string>('chat-client')?.value ?? '');
    effect(() => {
      const text = this.draft();
      if (text.trim()) draftStore.save('chat-client', text);
      else draftStore.clear('chat-client');
    });
    this.load(true);

    // Real time: new messages, read receipts and a reload after each reconnection.
    this.stream.messages$.pipe(takeUntilDestroyed()).subscribe((m) => this.receive(m));
    this.stream.reads$.pipe(takeUntilDestroyed()).subscribe((r) => {
      const from = r.by === 'TRAINER' ? 'CLIENT' : 'TRAINER';
      this.conversation.update((c) =>
        c
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.senderRole === from && !m.readAt && Date.parse(m.createdAt) <= Date.parse(r.readAt) ? { ...m, readAt: r.readAt } : m
              ),
            }
          : c
      );
    });
    this.stream.connected$.pipe(takeUntilDestroyed()).subscribe(() => {
      if (!this.loading()) this.refresh();
    });
    // Without the stream (connection lost, old browser): ask every 10 s as before.
    interval(10000)
      .pipe(
        filter(() => !this.stream.live() && !this.loading()),
        switchMap(() => this.messageService.getMine().pipe(catchError(() => EMPTY))),
        takeUntilDestroyed()
      )
      .subscribe((c) => this.apply(c));
    interval(30000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.now.set(Date.now()));
    // The "escribiendo…" bubble appears at the bottom: keep it in view.
    effect(() => {
      if (this.trainerTyping() && this.nearBottom()) this.scrollToBottom();
    });
  }

  load(first = false): void {
    if (first) this.loading.set(true);
    this.error.set(null);
    this.messageService.getMine().subscribe({
      next: (c) => {
        this.loading.set(false);
        this.apply(c, true);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo cargar la conversación.'));
      },
    });
  }

  private refresh(): void {
    this.messageService.getMine().subscribe({ next: (c) => this.apply(c), error: () => {} });
  }

  private apply(c: MyConversation, first = false): void {
    const prev = this.conversation();
    const prevLastId = prev?.messages[prev.messages.length - 1]?.id;
    const wasNearBottom = this.nearBottom();
    this.conversation.set(c);
    if (!c.enabled) return;
    const changed = c.messages[c.messages.length - 1]?.id !== prevLastId;
    this.markReadIfSeen();
    if (first || (changed && wasNearBottom)) this.scrollToBottom();
    else if (changed) this.unseenBelow.set(true);
  }

  /** A message from the stream: added once (the sender's own answer may arrive after it). */
  private receive(m: ChatMessage): void {
    const c = this.conversation();
    if (!c?.enabled || c.messages.some((x) => x.id === m.id)) return;
    const wasNearBottom = this.nearBottom();
    this.conversation.set({ ...c, messages: [...c.messages, m] });
    if (m.senderRole === 'TRAINER') this.markReadIfSeen();
    if (wasNearBottom || m.senderRole === 'CLIENT') this.scrollToBottom();
    else this.unseenBelow.set(true);
  }

  /** Read only when the chat is really in front of the client. */
  private markReadIfSeen(): void {
    const c = this.conversation();
    if (!c?.enabled || document.visibilityState !== 'visible') return;
    if (c.messages.some((m) => m.senderRole === 'TRAINER' && !m.readAt)) {
      this.messageService.markMineRead().subscribe({ error: () => {} });
    }
  }

  onVisibility(): void {
    if (document.visibilityState === 'visible') this.markReadIfSeen();
  }

  private nearBottom(): boolean {
    const el = this.body()?.nativeElement;
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM;
  }

  onScroll(): void {
    if (this.unseenBelow() && this.nearBottom()) this.unseenBelow.set(false);
  }

  scrollToBottom(smooth = false): void {
    this.unseenBelow.set(false);
    setTimeout(() => {
      const el = this.body()?.nativeElement;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    });
  }

  onDraft(text: string): void {
    this.draft.set(text);
    this.stream.notifyTyping(null, text);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      this.send();
    }
  }

  send(): void {
    const content = this.draft().trim();
    if (!content) return;
    this.post(content, () => this.draft.set(''));
  }

  /** "👍 Hecho": sent as it is, without touching what is being written. */
  sendDone(): void {
    this.post(DONE);
  }

  private post(content: string, onSent?: () => void): void {
    if (this.sending()) return;
    this.sending.set(true);
    this.messageService.sendMine(content).subscribe({
      next: (msg) => {
        this.sending.set(false);
        onSent?.();
        this.stream.sent(null);
        this.receive(msg);
        this.scrollToBottom();
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(err, 'No se pudo enviar el mensaje.');
      },
    });
  }

  back(): void {
    if (this.router.lastSuccessfulNavigation?.previousNavigation) this.location.back();
    else this.router.navigateByUrl('/client/dashboard');
  }

  toggleMenu(): void {
    this.addOpen.set(false);
    this.menuOpen.update((v) => !v);
  }

  toggleAdd(): void {
    this.menuOpen.set(false);
    this.addOpen.update((v) => !v);
  }

  closeMenus(): void {
    this.menuOpen.set(false);
    this.addOpen.set(false);
  }

  onDocumentClick(event: MouseEvent): void {
    if (!this.menuOpen() && !this.addOpen()) return;
    const target = event.target as Element | null;
    if (!target?.closest('.pop-wrap') || !this.host.nativeElement.contains(target)) this.closeMenus();
  }

  isToday(d: Date): boolean {
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }

  isYesterday(d: Date): boolean {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    return d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate();
  }
}
