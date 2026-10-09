import { Component, HostListener, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { VideoService } from '../../../core/services/video.service';
import { VideoClientOption } from '../../../shared/components/video-upload-dialog';
import { TechniqueVideo } from '../../../shared/models/video.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { ExampleGroup, sameExercise } from './video-utils';

/**
 * Sends one of the trainer's demonstration videos again without uploading it (POST /videos/{id}/share).
 * - With `client` (from «Adjuntar vídeo de ejemplo» while correcting): choose which example; the ones
 *   of the same exercise first. «Subir uno nuevo» opens the upload dialog instead.
 * - With `group` («Tus vídeos de ejemplo»): choose the clients.
 */
@Component({
  selector: 'app-video-share-dialog',
  imports: [MatIconModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="vs-title" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <h2 id="vs-title">{{ client() ? 'Adjuntar vídeo de ejemplo' : 'Enviar vídeo de ejemplo' }}</h2>
          <button type="button" class="icon-btn" (click)="close()" aria-label="Cerrar" [disabled]="sending()"><mat-icon>close</mat-icon></button>
        </div>

        <div class="modal-body">
          @if (client(); as c) {
            <p class="lead">Para <b>{{ c.name }}</b>@if (exercise()) {<span> · {{ exercise() }}</span>}. Elige uno de tus vídeos o sube uno nuevo.</p>
            <ul class="opts" role="radiogroup" aria-label="Tus vídeos de ejemplo">
              @for (g of orderedGroups(); track g.key) {
                @let has = g.clientIds.has(c.id);
                <li>
                  <label class="opt" [class.on]="pickedKey() === g.key" [class.off]="has">
                    <input type="radio" name="vs-example" [value]="g.key" [checked]="pickedKey() === g.key" [disabled]="has"
                           (change)="pickedKey.set(g.key)" />
                    <span class="th" aria-hidden="true"><mat-icon>play_arrow</mat-icon></span>
                    @let same = !!exercise() && sameExercise(g.exerciseName, exercise()!);
                    <span class="ot">
                      <b>{{ g.exerciseName }}</b>
                      <small>Enviado a {{ g.clientIds.size }}@if (has) { · ya lo tiene }@if (same) {<span class="same-sm"> · mismo ejercicio</span>}</small>
                    </span>
                    @if (same) { <span class="pill" aria-hidden="true">Mismo ejercicio</span> }
                  </label>
                </li>
              }
            </ul>
          } @else if (group(); as g) {
            <div class="ex">
              <span class="th" aria-hidden="true"><mat-icon>play_arrow</mat-icon></span>
              <span class="ot"><b>{{ g.exerciseName }}</b><small>Enviado a {{ g.clientIds.size }} · se envía el mismo vídeo, sin volver a subirlo</small></span>
            </div>
            <label class="search">
              <mat-icon aria-hidden="true">search</mat-icon>
              <input type="search" placeholder="Buscar cliente…" aria-label="Buscar cliente" autocomplete="off"
                     [value]="query()" (input)="query.set($any($event.target).value)" />
            </label>
            <ul class="opts clients" aria-label="Clientes">
              @for (c of filteredClients(); track c.id) {
                @let has = g.clientIds.has(c.id);
                <li>
                  <label class="opt" [class.on]="picked().has(c.id)" [class.off]="has">
                    <input type="checkbox" [checked]="picked().has(c.id) || has" [disabled]="has" (change)="toggleClient(c.id)" />
                    <span class="ot"><b>{{ c.name }}</b>@if (has) { <small>Ya lo tiene</small> }</span>
                  </label>
                </li>
              } @empty {
                <li class="none">Ningún cliente coincide con «{{ query() }}».</li>
              }
            </ul>
          }
          @if (error()) {
            <div class="alert error"><mat-icon>error</mat-icon><span>{{ error() }}</span></div>
          }
        </div>

        <div class="modal-foot">
          @if (client()) {
            <button type="button" class="btn btn-outline" (click)="uploadNew.emit()" [disabled]="sending()"><mat-icon>upload</mat-icon> Subir uno nuevo</button>
          } @else {
            <button type="button" class="btn btn-outline" (click)="close()" [disabled]="sending()">Cancelar</button>
          }
          <button type="button" class="btn btn-primary" (click)="send()" [disabled]="!canSend()">
            <mat-icon>send</mat-icon> {{ sending() ? 'Enviando…' : sendLabel() }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .modal-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
    .lead { margin: 0; font-size: .9rem; color: var(--text-muted); }
    .lead b { color: var(--text); }
    .opts { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
    .opts.clients { max-height: min(46vh, 360px); overflow-y: auto; overscroll-behavior: contain; padding: 2px; }
    .opt {
      display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 7px 10px; border-radius: 13px; cursor: pointer;
      border: 1px solid var(--border); background: var(--surface); transition: border-color .15s, background .15s;
    }
    .opt:hover { border-color: var(--border-strong); }
    .opt.on { border-color: var(--brand-400); background: var(--brand-50); }
    .opt.off { cursor: default; opacity: .65; }
    .opt input { accent-color: var(--brand); width: 18px; height: 18px; margin: 0; flex: none; }
    .th {
      width: 34px; height: 44px; border-radius: 8px; flex: none; display: grid; place-items: center; color: var(--on-dark-1);
      background: linear-gradient(160deg, color-mix(in srgb, var(--ink-800) 75%, var(--on-dark-4)), var(--ink-800));
    }
    .th mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .ot { flex: 1; min-width: 0; }
    .ot b { display: block; font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ot small { display: block; font-size: 12px; color: var(--text-subtle); }
    .pill { flex: none; padding: 3px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--violet-bg); color: var(--violet-fg); }
    .ex { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 14px; background: var(--ink-50); border: 1px solid var(--border); }
    .search {
      display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 12px; cursor: text;
      border: 1px solid var(--border); background: var(--surface); color: var(--text-subtle);
    }
    .search:focus-within { border-color: var(--brand); box-shadow: var(--ring); }
    .search mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; font-size: 14px; color: var(--text); }
    .search input:focus-visible { box-shadow: none; }
    .none { padding: 10px; font-size: 13px; color: var(--text-muted); }
    .same-sm { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    @media (max-width: 640px) {
      .pill { display: none; }
      .same-sm { position: static; width: auto; height: auto; overflow: visible; clip-path: none; color: var(--violet-fg); font-weight: 600; }
      .search { height: 44px; }
      .modal-foot .btn { flex: 1 1 auto; min-height: 44px; }
    }
  `,
})
export class VideoShareDialog implements OnInit {
  private readonly videos = inject(VideoService);

  readonly groups = input<ExampleGroup[]>([]);
  readonly clients = input<VideoClientOption[]>([]);
  /** Attaching while correcting: the client is fixed, the example is chosen. */
  readonly client = input<VideoClientOption | null>(null);
  readonly exercise = input<string | null>(null);
  /** Sending one example to more clients. */
  readonly group = input<ExampleGroup | null>(null);

  readonly closed = output<void>();
  readonly shared = output<TechniqueVideo[]>();
  readonly uploadNew = output<void>();

  readonly sameExercise = sameExercise;
  readonly pickedKey = signal<string | null>(null);
  readonly picked = signal<Set<number>>(new Set());
  readonly query = signal('');
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);

  /** Same exercise first, then the most sent. */
  readonly orderedGroups = computed(() => {
    const ex = this.exercise();
    return [...this.groups()].sort((a, b) =>
      Number(!!ex && sameExercise(b.exerciseName, ex)) - Number(!!ex && sameExercise(a.exerciseName, ex))
      || b.clientIds.size - a.clientIds.size);
  });

  readonly filteredClients = computed(() => {
    const q = normalize(this.query());
    return q ? this.clients().filter((c) => normalize(c.name).includes(q)) : this.clients();
  });

  readonly canSend = computed(() => !this.sending() && (this.client() ? this.pickedKey() != null : this.picked().size > 0));

  readonly sendLabel = computed(() => {
    const c = this.client();
    if (c) return `Enviar a ${c.name.split(' ')[0]}`;
    const n = this.picked().size;
    return n === 1 ? 'Enviar a 1 cliente' : `Enviar a ${n} clientes`;
  });

  ngOnInit(): void {
    const c = this.client();
    if (c) {
      const first = this.orderedGroups().find((g) => !g.clientIds.has(c.id));
      const ex = this.exercise();
      if (first && (!ex || sameExercise(first.exerciseName, ex))) this.pickedKey.set(first.key);
    }
  }

  toggleClient(id: number): void {
    this.picked.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  send(): void {
    if (!this.canSend()) return;
    const c = this.client();
    const group = c ? this.groups().find((g) => g.key === this.pickedKey()) : this.group();
    if (!group) return;
    const ids = c ? [c.id] : [...this.picked()];
    this.sending.set(true);
    this.error.set(null);
    this.videos.share(group.latest.id, ids).subscribe({
      next: (copies) => {
        this.sending.set(false);
        this.shared.emit(copies);
      },
      error: (err) => {
        this.sending.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo enviar el vídeo.'));
      },
    });
  }

  @HostListener('document:keydown.escape')
  close(): void {
    if (this.sending()) return;
    this.closed.emit();
  }
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}
