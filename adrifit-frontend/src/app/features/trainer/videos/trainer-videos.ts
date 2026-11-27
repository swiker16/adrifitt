import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { forkJoin } from 'rxjs';
import { ClientService } from '../../../core/services/client.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { VideoService } from '../../../core/services/video.service';
import { WorkoutLogService } from '../../../core/services/workout-log.service';
import { WorkoutService } from '../../../core/services/workout.service';
import { VideoClientOption, VideoUploadDialog } from '../../../shared/components/video-upload-dialog';
import { TechniqueVideo } from '../../../shared/models/video.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { drafts as draftStore } from '../../../shared/utils/drafts';
import { LibraryTabs } from '../library/library-tabs';
import { ReviewPlayer } from './review-player';
import { VideoShareDialog } from './video-share-dialog';
import {
  ExampleGroup, ExerciseContext, ago, exerciseContext, firstName, groupExamples, initials, kg, relDateTime, relDay,
  sameExercise, waiting,
} from './video-utils';
import { ConfirmService } from '../../../core/services/confirm.service';

type Filter = 'PENDING' | 'DONE' | 'MINE';
type ShareState = { kind: 'attach'; client: VideoClientOption; exercise: string } | { kind: 'group'; group: ExampleGroup };

interface ListGroup {
  id: string;
  title: string;
  items: TechniqueVideo[];
  dim?: boolean;
}

/** The client's training, loaded once per client for the «Contexto» boxes. */
type Training = { ctxFor: (exercise: string) => ExerciseContext } | 'loading' | 'error';

/** Two panes (queue | video) from here; below, one at a time. */
const WIDE = '(min-width: 1280px)';
const DEFAULT_PHRASES = ['Buena profundidad', 'Rodillas hacia fuera', 'Pecho arriba', 'Graba otra serie', 'Baja el peso'];
const AVATAR_TONES = ['brand', 'success', 'info', 'violet', 'warning'];

/** Trainer inbox of technique videos: correct the clients' executions one at a time and send demonstrations. */
@Component({
  selector: 'app-trainer-videos',
  imports: [FormsModule, RouterLink, MatIconModule, LibraryTabs, ReviewPlayer, VideoUploadDialog, VideoShareDialog],
  templateUrl: './trainer-videos.html',
  styleUrl: './trainer-videos.scss',
  host: { '[class.detail-open]': 'detailOpen()' },
})
export class TrainerVideos implements OnInit {
  private readonly videoService = inject(VideoService);
  private readonly confirmer = inject(ConfirmService);
  private readonly clientService = inject(ClientService);
  private readonly workoutService = inject(WorkoutService);
  private readonly workoutLogs = inject(WorkoutLogService);
  private readonly notify = inject(NotifyService);
  private readonly dashboard = inject(DashboardService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly videos = signal<TechniqueVideo[]>([]);
  readonly clients = signal<VideoClientOption[]>([]);
  readonly exercises = signal<string[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly filter = signal<Filter>('PENDING');
  readonly clientFilter = signal<number | null>(null);
  readonly selectedId = signal<number | null>(null);
  /** One-pane mode: the video is open over the queue. */
  readonly open = signal(false);
  readonly wide = signal(typeof matchMedia !== 'undefined' && matchMedia(WIDE).matches);
  readonly now = signal(Date.now());

  /** Upload dialog (with the client and exercise already chosen when attaching). */
  readonly upload = signal<{ clientId: number | null; exercise: string | null } | null>(null);
  /** Share dialog: attach to the open video's client, or send one example to more clients. */
  readonly share = signal<ShareState | null>(null);

  /** Correction drafts and the reviewed video being edited / saved. */
  readonly drafts = signal<Record<number, string>>({});
  readonly editing = signal<number | null>(null);
  readonly savingId = signal<number | null>(null);

  /** Quick phrases, kept on this device. */
  readonly phrases = signal<string[]>(DEFAULT_PHRASES);
  readonly editPhrases = signal(false);

  private readonly training = signal<Record<number, Training>>({});

  // ── Lists ────────────────────────────────────────────────────────────────

  private readonly forClient = computed(() => {
    const id = this.clientFilter();
    return id == null ? this.videos() : this.videos().filter((v) => v.clientId === id);
  });
  /** Oldest first: the client has been waiting longest. */
  readonly pending = computed(() => this.forClient().filter((v) => this.isPending(v)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
  readonly done = computed(() => this.forClient().filter((v) => v.source === 'CLIENT' && !!v.reviewedAt)
    .sort((a, b) => (b.reviewedAt ?? '').localeCompare(a.reviewedAt ?? '')));
  readonly mine = computed(() => this.forClient().filter((v) => v.source === 'TRAINER').sort((a, b) => b.createdAt.localeCompare(a.createdAt)));

  readonly groups = computed<ListGroup[]>(() => {
    switch (this.filter()) {
      case 'PENDING':
        return [
          { id: 'pending', title: 'Más antiguos primero', items: this.pending() },
          { id: 'recent', title: 'Corregidos recientemente', items: this.done().slice(0, 3), dim: true },
        ];
      case 'DONE':
        return [{ id: 'done', title: 'Últimos corregidos primero', items: this.done() }];
      default:
        return [{ id: 'mine', title: 'Enviados por ti', items: this.mine() }];
    }
  });
  private readonly listed = computed(() => this.groups().flatMap((g) => g.items));
  readonly selected = computed(() => this.videos().find((v) => v.id === this.selectedId()) ?? null);
  readonly detailOpen = computed(() => !this.wide() && this.open() && !!this.selected());
  /** The video on screen: always in two panes; on the phone, only once opened. */
  readonly shown = computed(() => (this.wide() || this.open() ? this.selected() : null));

  /** «3 vídeos esperan tu corrección · el más antiguo, desde hace 2 días». */
  readonly summary = computed(() => {
    const p = this.pending();
    if (!p.length) return this.clientFilter() == null ? 'Todo corregido: no tienes vídeos esperando.' : 'Este cliente no tiene vídeos esperando.';
    const head = p.length === 1 ? '1 vídeo espera tu corrección' : `${p.length} vídeos esperan tu corrección`;
    return `${head} · ${p.length === 1 ? 'desde' : 'el más antiguo, desde'} hace ${ago(p[0].createdAt, this.now())}`;
  });

  readonly examples = computed(() => groupExamples(this.videos()));
  readonly trainerCount = computed(() => this.videos().filter((v) => v.source === 'TRAINER').length);

  /** «1 de 3» in the pending queue. */
  readonly position = computed(() => {
    const v = this.selected();
    if (!v || !this.isPending(v)) return null;
    const i = this.pending().findIndex((x) => x.id === v.id);
    return i < 0 ? null : `${i + 1} de ${this.pending().length}`;
  });

  readonly context = computed<(ExerciseContext & { state: 'loading' | 'error' | 'ready'; previous: number }) | null>(() => {
    const v = this.selected();
    if (!v || v.source !== 'CLIENT') return null;
    const t = this.training()[v.clientId];
    const previous = this.videos().filter((x) => x.clientId === v.clientId && x.source === 'CLIENT' && x.id !== v.id
      && x.createdAt < v.createdAt && sameExercise(x.exerciseName, v.exerciseName)).length;
    const none: ExerciseContext = { last: null, oneRepMaxKg: null };
    if (!t || t === 'loading') return { state: 'loading', previous, ...none };
    if (t === 'error') return { state: 'error', previous, ...none };
    return { state: 'ready', previous, ...t.ctxFor(v.exerciseName) };
  });

  readonly Math = Math;
  readonly firstName = firstName;
  readonly initials = initials;
  readonly kg = kg;
  readonly relDay = relDay;
  readonly relDateTime = relDateTime;

  constructor() {
    // Corrections being written survive leaving the page (per video).
    this.drafts.set(draftStore.load<Record<number, string>>('video-feedback')?.value ?? {});
    effect(() => {
      const d = this.drafts();
      if (Object.keys(d).length) draftStore.save('video-feedback', d);
      else draftStore.clear('video-feedback');
    });
    this.phrases.set(this.loadPhrases());

    // Two panes: always a video open (the first of the list when the open one is not in it).
    effect(() => {
      const list = this.listed();
      if (!this.wide() || this.loading()) return;
      const id = untracked(this.selectedId);
      if (!list.some((v) => v.id === id)) this.selectedId.set(list[0]?.id ?? null);
    });

    // The client's training for the context boxes, once per client.
    effect(() => {
      const v = this.selected();
      if (v?.source === 'CLIENT') untracked(() => this.loadTraining(v.clientId));
    });

    const destroyRef = inject(DestroyRef);
    if (typeof matchMedia !== 'undefined') {
      const mq = matchMedia(WIDE);
      const onChange = () => this.wide.set(mq.matches);
      mq.addEventListener('change', onChange);
      destroyRef.onDestroy(() => mq.removeEventListener('change', onChange));
    }
    const tick = setInterval(() => this.now.set(Date.now()), 60_000);
    destroyRef.onDestroy(() => clearInterval(tick));
  }

  ngOnInit(): void {
    const clientId = Number(this.route.snapshot.queryParamMap.get('clientId'));
    if (clientId) this.clientFilter.set(clientId);
    this.load();
    this.clientService.findAll().subscribe({
      next: (list) => this.clients.set(
        list.map((c) => ({ id: c.id, name: `${c.firstName} ${c.lastName}`.trim() }))
          .sort((a, b) => a.name.localeCompare(b.name, 'es'))),
      error: () => undefined,
    });
    this.workoutService.findAll().subscribe({
      next: (list) => this.exercises.set(
        [...new Set(list.flatMap((w) => w.exercises.map((e) => e.exerciseName)))].sort((a, b) => a.localeCompare(b, 'es'))),
      error: () => undefined,
    });
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.videoService.findAll(false).subscribe({
      next: (list) => {
        this.videos.set(list);
        this.now.set(Date.now());
        // Nothing to correct: show what was corrected.
        if (this.filter() === 'PENDING' && !this.pending().length) this.filter.set(this.done().length || !this.mine().length ? 'DONE' : 'MINE');
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.loadError.set(apiErrorMessage(err, 'No se pudieron cargar los vídeos.'));
      },
    });
  }

  // ── Queue ────────────────────────────────────────────────────────────────

  isPending(v: TechniqueVideo): boolean {
    return v.source === 'CLIENT' && !v.reviewedAt;
  }

  setFilter(f: Filter): void {
    this.filter.set(f);
    this.editPhrases.set(false);
  }

  setClientFilter(id: number | null): void {
    this.clientFilter.set(id);
    this.router.navigate([], { queryParams: { clientId: id ?? null }, replaceUrl: true });
  }

  select(v: TechniqueVideo): void {
    if (this.selectedId() !== v.id) this.editPhrases.set(false);
    this.selectedId.set(v.id);
    this.open.set(true);
    if (!this.wide()) this.scrollTop();
  }

  back(): void {
    this.open.set(false);
    this.scrollTop();
  }

  wait(v: TechniqueVideo) {
    return waiting(v.createdAt, this.now());
  }

  /** Line under the exercise in the queue. */
  sub(v: TechniqueVideo): string {
    const who = v.clientName ?? 'Cliente';
    if (v.source === 'TRAINER') return `Para ${who} · ${relDay(v.createdAt, this.now())}`;
    if (v.reviewedAt) return `${who} · corregido ${relDay(v.reviewedAt, this.now())}`;
    return v.note ? `${who} · «${v.note}»` : who;
  }

  tone(v: TechniqueVideo): string {
    return AVATAR_TONES[v.clientId % AVATAR_TONES.length];
  }

  duration(seconds: number | null): string {
    if (!seconds) return '';
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  // ── Correction ───────────────────────────────────────────────────────────

  draft(v: TechniqueVideo): string {
    return this.drafts()[v.id] ?? (this.editing() === v.id ? v.feedback ?? '' : '');
  }

  hasDraft(v: TechniqueVideo): boolean {
    return !!this.drafts()[v.id]?.trim();
  }

  setDraft(v: TechniqueVideo, text: string): void {
    this.drafts.update((d) => ({ ...d, [v.id]: text }));
  }

  startEdit(v: TechniqueVideo): void {
    this.setDraft(v, v.feedback ?? '');
    this.editing.set(v.id);
  }

  cancelEdit(v: TechniqueVideo): void {
    this.editing.set(null);
    this.forgetDraft(v.id);
  }

  /** Inserts a quick phrase where the cursor is (or at the end), as its own sentence. */
  insertPhrase(v: TechniqueVideo, phrase: string, area: HTMLTextAreaElement): void {
    const text = this.draft(v);
    const focused = document.activeElement === area || area.selectionStart !== area.selectionEnd;
    const at = focused ? area.selectionStart : text.length;
    const before = text.slice(0, at);
    const after = text.slice(focused ? area.selectionEnd : text.length);
    const sentence = /[.!?…:]$/.test(phrase) ? phrase : `${phrase}.`;
    const sep = !before || /\s$/.test(before) ? '' : (/[.!?…:]$/.test(before.trimEnd()) ? ' ' : '. ');
    const tail = after && !/^\s/.test(after) ? ' ' : '';
    const next = before + sep + sentence + tail + after;
    this.setDraft(v, next.slice(0, 2000));
    const caret = Math.min(2000, (before + sep + sentence + tail).length);
    setTimeout(() => {
      area.focus();
      area.setSelectionRange(caret, caret);
    });
  }

  /** Ctrl/⌘ + Intro: send (and go to the next one). */
  onKeydown(event: KeyboardEvent, v: TechniqueVideo): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.saveFeedback(v);
    }
  }

  saveFeedback(v: TechniqueVideo): void {
    const text = this.draft(v).trim();
    if (!text || this.savingId() != null) return;
    const wasPending = this.isPending(v);
    // Decided now: the next of the queue once this one is out of it.
    const queue = this.pending();
    const i = queue.findIndex((x) => x.id === v.id);
    const next = wasPending ? queue[i + 1] ?? queue[i - 1] ?? null : null;
    this.savingId.set(v.id);
    this.videoService.review(v.id, text).subscribe({
      next: (updated) => {
        this.savingId.set(null);
        this.editing.set(null);
        this.forgetDraft(v.id);
        this.videos.update((list) => list.map((x) => (x.id === v.id ? updated : x)));
        this.dashboard.notifyChanged();
        if (!wasPending) {
          this.notify.success(`Corrección actualizada para ${firstName(v.clientName)}`);
        } else if (next) {
          this.notify.success(`Corrección enviada a ${firstName(v.clientName)} · siguiente vídeo`);
          this.selectedId.set(next.id);
          this.scrollTop();
        } else {
          this.notify.success(`Corrección enviada a ${firstName(v.clientName)}. ¡Todo corregido!`);
          this.filter.set('DONE');
          this.selectedId.set(v.id);
        }
      },
      error: (err) => {
        this.savingId.set(null);
        this.notify.error(err, 'No se pudo enviar la corrección.');
      },
    });
  }

  async remove(v: TechniqueVideo): Promise<void> {
    const whose = v.source === 'TRAINER' ? `que enviaste a ${v.clientName ?? 'tu cliente'}` : `de ${v.clientName ?? 'tu cliente'}`;
    if (!await this.confirmer.ask(`¿Eliminar el vídeo «${v.exerciseName}» ${whose}?`)) return;
    const list = this.listed();
    const i = list.findIndex((x) => x.id === v.id);
    const next = list[i + 1] ?? list[i - 1] ?? null;
    this.videoService.delete(v.id).subscribe({
      next: () => {
        this.videos.update((all) => all.filter((x) => x.id !== v.id));
        this.forgetDraft(v.id);
        this.notify.success('Vídeo eliminado');
        this.dashboard.notifyChanged();
        if (this.wide() && next) this.selectedId.set(next.id);
        else this.open.set(false);
      },
      error: (err) => this.notify.error(err, 'No se pudo eliminar el vídeo.'),
    });
  }

  // ── Quick phrases (this device) ──────────────────────────────────────────

  addPhrase(input: HTMLInputElement): void {
    const text = input.value.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!text) return;
    if (!this.phrases().some((p) => p.toLowerCase() === text.toLowerCase())) {
      this.phrases.update((p) => [...p, text].slice(0, 20));
      this.savePhrases();
    }
    input.value = '';
    input.focus();
  }

  removePhrase(i: number): void {
    this.phrases.update((p) => p.filter((_, j) => j !== i));
    this.savePhrases();
  }

  resetPhrases(): void {
    this.phrases.set(DEFAULT_PHRASES);
    this.savePhrases();
  }

  private phrasesKey(): string {
    let user = 'anon';
    try {
      user = String(JSON.parse(localStorage.getItem('adrifit_user') ?? '{}').userId ?? 'anon');
    } catch {
      // ignore
    }
    return `adrifit_video_phrases_${user}`;
  }

  private loadPhrases(): string[] {
    try {
      const raw = localStorage.getItem(this.phrasesKey());
      const list = raw ? JSON.parse(raw) : null;
      return Array.isArray(list) && list.every((p) => typeof p === 'string') ? list : DEFAULT_PHRASES;
    } catch {
      return DEFAULT_PHRASES;
    }
  }

  private savePhrases(): void {
    try {
      localStorage.setItem(this.phrasesKey(), JSON.stringify(this.phrases()));
    } catch {
      // Storage blocked: they last until the page is closed.
    }
  }

  // ── Examples: upload or share ────────────────────────────────────────────

  /** «Adjuntar vídeo de ejemplo»: one of the trainer's videos if there are any, or a new upload. */
  attach(v: TechniqueVideo): void {
    if (this.examples().length) {
      this.share.set({ kind: 'attach', client: { id: v.clientId, name: v.clientName ?? 'tu cliente' }, exercise: v.exerciseName });
    } else {
      this.upload.set({ clientId: v.clientId, exercise: v.exerciseName });
    }
  }

  shareGroup(group: ExampleGroup): void {
    this.share.set({ kind: 'group', group });
  }

  /** «Reenviar a otros clientes» from one of the trainer's own videos. */
  shareVideo(v: TechniqueVideo): void {
    const group = this.examples().find((g) => sameExercise(g.exerciseName, v.exerciseName));
    if (group) this.share.set({ kind: 'group', group: { ...group, latest: v } });
  }

  uploadInstead(): void {
    const s = this.share();
    this.share.set(null);
    this.upload.set(s?.kind === 'attach' ? { clientId: s.client.id, exercise: s.exercise } : { clientId: null, exercise: null });
  }

  onShared(copies: TechniqueVideo[]): void {
    this.share.set(null);
    if (!copies.length) {
      this.notify.success('Ya tenían ese vídeo: no se ha enviado de nuevo');
      return;
    }
    this.videos.update((list) => [...copies, ...list]);
    this.notify.success(copies.length === 1
      ? `Vídeo de ejemplo enviado a ${firstName(copies[0].clientName)}`
      : `Vídeo de ejemplo enviado a ${copies.length} clientes`);
  }

  onUploaded(video: TechniqueVideo): void {
    const reviewing = this.upload()?.exercise != null && this.selected()?.source === 'CLIENT';
    this.upload.set(null);
    this.videos.update((list) => [video, ...list]);
    this.notify.success(`Vídeo enviado a ${video.clientName ?? 'tu cliente'}`);
    if (!reviewing) {
      this.filter.set('MINE');
      this.selectedId.set(video.id);
    }
  }

  showAllMine(): void {
    this.setClientFilter(null);
    this.setFilter('MINE');
    this.open.set(false);
    this.scrollTop();
  }

  // ── internals ────────────────────────────────────────────────────────────

  private forgetDraft(id: number): void {
    this.drafts.update((d) => {
      const { [id]: _, ...rest } = d;
      return rest;
    });
  }

  private loadTraining(clientId: number): void {
    const t = this.training()[clientId];
    if (t && t !== 'error') return;
    this.training.update((m) => ({ ...m, [clientId]: 'loading' }));
    forkJoin({ logs: this.workoutLogs.findForClient(clientId), progress: this.workoutLogs.progressForClient(clientId) }).subscribe({
      next: ({ logs, progress }) => this.training.update((m) => ({
        ...m, [clientId]: { ctxFor: (exercise: string) => exerciseContext(exercise, logs, progress) },
      })),
      error: () => this.training.update((m) => ({ ...m, [clientId]: 'error' })),
    });
  }

  /** The app scrolls inside its main frame, not the window. */
  private scrollTop(): void {
    setTimeout(() => {
      const main = document.querySelector('.main');
      if (main) main.scrollTop = 0;
      window.scrollTo(0, 0);
    });
  }
}
