import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { Observable, Subject, debounceTime } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { DashboardService } from './dashboard.service';
import { MessageService } from './message.service';
import {
  ChatMessage,
  StreamPresence,
  StreamRead,
  StreamReady,
  StreamTyping,
} from '../../shared/models/message.model';

/**
 * - `off`: not started (or the session ended).
 * - `connecting`: first connection.
 * - `live`: messages arrive at once.
 * - `retrying`: the connection dropped; it comes back by itself (the pages poll meanwhile).
 * - `unsupported`: this browser has no EventSource: the pages poll.
 */
export type StreamState = 'off' | 'connecting' | 'live' | 'retrying' | 'unsupported';

/** Pings arrive every 10 s: with nothing for this long the connection is taken as lost. */
const SILENCE_MS = 35_000;
/** Waits before reconnecting, growing while it keeps failing. */
const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 20_000, 30_000];
/** "Escribiendo…" goes away when no new signal arrives for this long. */
const TYPING_SHOWN_MS = 6_000;
/** At most one "escribiendo…" signal every 3 s per conversation. */
const TYPING_SENT_EVERY_MS = 3_000;

/** Key of who is typing / connected: the trainer, or a client by id. */
export type PeerKey = 'trainer' | `client:${number}`;

export const peerKey = (role: 'TRAINER' | 'CLIENT', clientId: number | null): PeerKey =>
  role === 'TRAINER' ? 'trainer' : `client:${clientId ?? 0}`;

/**
 * Chat in real time for the whole private area (started by the client and trainer layouts): one
 * Server-Sent Events connection (`GET /api/messages/stream`) brings new messages, read receipts,
 * "escribiendo…" and who is connected. `EventSource` can't send the session header, so each connection
 * asks first for a single-use ticket. When it drops it comes back by itself (waiting a little longer
 * each time, or at once when the device is back online or the app comes to the front); meanwhile
 * `live()` is false and the chat pages go back to asking every 10 s.
 */
@Injectable({ providedIn: 'root' })
export class MessageStreamService {
  private readonly api = inject(MessageService);
  private readonly auth = inject(AuthService);
  private readonly dashboards = inject(DashboardService);
  private readonly zone = inject(NgZone);

  readonly state = signal<StreamState>('off');
  readonly live = computed(() => this.state() === 'live');

  private readonly messages = new Subject<ChatMessage>();
  private readonly reads = new Subject<StreamRead>();
  private readonly connected = new Subject<void>();
  private readonly badgeChanges = new Subject<void>();

  /** New messages of the user's conversations (also the ones he sent from another device). */
  readonly messages$: Observable<ChatMessage> = this.messages.asObservable();
  /** Read receipts, both ways. */
  readonly reads$: Observable<StreamRead> = this.reads.asObservable();
  /** Each (re)connection: the pages reload once, in case something arrived while it was down. */
  readonly connected$: Observable<void> = this.connected.asObservable();

  /** Who is writing right now. */
  readonly typing = signal<ReadonlySet<PeerKey>>(new Set());
  /** Who is connected right now (only meaningful while live). */
  readonly online = signal<ReadonlySet<PeerKey>>(new Set());
  /** When each one left, as the stream told it (newer than what the page loaded). */
  readonly lastSeen = signal<ReadonlyMap<PeerKey, string>>(new Map());

  private users = 0;
  private generation = 0;
  private attempt = 0;
  private source: EventSource | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly typingTimers = new Map<PeerKey, ReturnType<typeof setTimeout>>();
  private readonly typingSent = new Map<string, number>();
  private listening = false;

  constructor() {
    // Menu badges (unread messages) follow the stream instead of waiting for the next minute.
    this.badgeChanges.pipe(debounceTime(400)).subscribe(() => this.dashboards.notifyChanged());
  }

  /** Keeps the stream open while `destroyRef` lives (the private area's layout). */
  start(destroyRef: DestroyRef): this {
    this.users++;
    if (this.users === 1) {
      this.listen();
      this.open();
    }
    destroyRef.onDestroy(() => {
      this.users = Math.max(0, this.users - 1);
      if (this.users === 0) this.stop();
    });
    return this;
  }

  isTyping(key: PeerKey): boolean {
    return this.typing().has(key);
  }

  /**
   * Tells the other side that this user is writing (`clientId`: the conversation, for the trainer;
   * null for a client). Called on every change of the text: sent at most every 3 s, and once with
   * "stopped" when the text is deleted.
   */
  notifyTyping(clientId: number | null, text: string): void {
    const key = String(clientId ?? 'me');
    const last = this.typingSent.get(key) ?? 0;
    const now = Date.now();
    if (!text.trim()) {
      if (last && now - last < TYPING_SHOWN_MS) {
        this.typingSent.delete(key);
        this.api.typing(clientId, false).subscribe({ error: () => {} });
      }
      return;
    }
    if (now - last < TYPING_SENT_EVERY_MS) return;
    this.typingSent.set(key, now);
    this.api.typing(clientId, true).subscribe({ error: () => {} });
  }

  /** After sending: the message itself clears the other side's indicator; the next key press signals again. */
  sent(clientId: number | null): void {
    this.typingSent.delete(String(clientId ?? 'me'));
  }

  // ── connection ────────────────────────────────────────────────────────

  private open(): void {
    this.clearTimer('retry');
    if (this.users === 0 || !this.auth.isAuthenticated()) return;
    if (typeof EventSource === 'undefined') {
      this.state.set('unsupported');
      return;
    }
    this.closeSource();
    if (this.state() !== 'live' && this.state() !== 'retrying') this.state.set('connecting');
    const gen = ++this.generation;
    this.api.streamTicket().subscribe({
      next: (t) => {
        if (gen === this.generation) this.zone.runOutsideAngular(() => this.connect(t.ticket, gen));
      },
      error: () => {
        if (gen === this.generation) this.retryLater();
      },
    });
  }

  private connect(ticket: string, gen: number): void {
    const source = new EventSource(this.api.streamUrl(ticket));
    this.source = source;
    const on = <T>(name: string, handle: (data: T) => void) =>
      source.addEventListener(name, (e) => {
        if (gen !== this.generation) return;
        this.heard();
        let data: T;
        try {
          data = JSON.parse((e as MessageEvent<string>).data) as T;
        } catch {
          return;
        }
        this.zone.run(() => handle(data));
      });
    on<StreamReady>('ready', (r) => this.onReady(r));
    on<ChatMessage>('message', (m) => this.onMessage(m));
    on<StreamRead>('read', (r) => {
      this.reads.next(r);
      this.badgeChanges.next();
    });
    on<StreamTyping>('typing', (t) => this.onTyping(t));
    on<StreamPresence>('presence', (p) => this.onPresence(p));
    on<number>('ping', () => {});
    source.onerror = () => {
      if (gen !== this.generation) return;
      // A used ticket can't reconnect: close it and ask for a new one.
      this.closeSource();
      this.zone.run(() => this.retryLater());
    };
    this.heard();
  }

  private onReady(r: StreamReady): void {
    this.attempt = 0;
    const online = new Set<PeerKey>();
    if (r.trainerOnline) online.add('trainer');
    for (const id of r.onlineClientIds ?? []) online.add(`client:${id}`);
    this.online.set(online);
    this.state.set('live');
    this.connected.next();
    this.badgeChanges.next();
  }

  private onMessage(m: ChatMessage): void {
    this.setTyping(peerKey(m.senderRole, m.clientId), false);
    this.messages.next(m);
    this.badgeChanges.next();
  }

  private onTyping(t: StreamTyping): void {
    this.setTyping(peerKey(t.role, t.clientId), t.typing);
  }

  private onPresence(p: StreamPresence): void {
    const key = peerKey(p.role, p.clientId);
    this.online.update((s) => {
      const next = new Set(s);
      if (p.online) next.add(key);
      else next.delete(key);
      return next;
    });
    if (!p.online) {
      this.setTyping(key, false);
      if (p.lastSeenAt) this.lastSeen.update((m) => new Map(m).set(key, p.lastSeenAt!));
    }
  }

  private setTyping(key: PeerKey, typing: boolean): void {
    const timer = this.typingTimers.get(key);
    if (timer) clearTimeout(timer);
    this.typingTimers.delete(key);
    if (typing) {
      this.typingTimers.set(
        key,
        this.zone.runOutsideAngular(() => setTimeout(() => this.zone.run(() => this.setTyping(key, false)), TYPING_SHOWN_MS)),
      );
    }
    if (this.typing().has(key) === typing) return;
    this.typing.update((s) => {
      const next = new Set(s);
      if (typing) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /** Something arrived: the connection is alive. */
  private heard(): void {
    this.clearTimer('silence');
    this.silenceTimer = setTimeout(() => {
      this.closeSource();
      this.zone.run(() => this.retryLater());
    }, SILENCE_MS);
  }

  private retryLater(): void {
    this.clearTimer('silence');
    if (this.users === 0) return;
    if (this.state() !== 'unsupported') this.state.set('retrying');
    this.online.set(new Set());
    const base = RETRY_MS[Math.min(this.attempt, RETRY_MS.length - 1)];
    this.attempt++;
    this.clearTimer('retry');
    this.retryTimer = this.zone.runOutsideAngular(() =>
      setTimeout(() => this.zone.run(() => this.open()), base + Math.round(Math.random() * 500)),
    );
  }

  /** Back online, or the app came to the front with the stream down: reconnect now. */
  private listen(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    const now = () => {
      if (this.users > 0 && this.state() === 'retrying') {
        this.attempt = 0;
        this.open();
      }
    };
    window.addEventListener('online', now);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') now();
    });
    // Leaving the page (or into the back/forward cache): close the stream so the other side sees it at
    // once; coming back from that cache opens it again.
    window.addEventListener('pagehide', () => {
      if (this.users === 0 || !this.source) return;
      this.generation++;
      this.closeSource();
      this.clearTimer('silence');
      this.state.set('retrying');
    });
    window.addEventListener('pageshow', (e) => {
      if ((e as PageTransitionEvent).persisted) now();
    });
  }

  private stop(): void {
    this.generation++;
    this.closeSource();
    this.clearTimer('retry');
    this.clearTimer('silence');
    this.typingTimers.forEach((t) => clearTimeout(t));
    this.typingTimers.clear();
    this.typingSent.clear();
    this.attempt = 0;
    this.state.set('off');
    this.typing.set(new Set());
    this.online.set(new Set());
    this.lastSeen.set(new Map());
  }

  private closeSource(): void {
    this.source?.close();
    this.source = null;
  }

  private clearTimer(which: 'retry' | 'silence'): void {
    const t = which === 'retry' ? this.retryTimer : this.silenceTimer;
    if (t) clearTimeout(t);
    if (which === 'retry') this.retryTimer = null;
    else this.silenceTimer = null;
  }
}
