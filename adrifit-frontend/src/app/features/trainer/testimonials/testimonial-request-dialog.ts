import { Component, HostListener, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ClientService } from '../../../core/services/client.service';
import { EmailService } from '../../../core/services/email.service';
import { Client } from '../../../shared/models/client.model';
import { apiErrorMessage } from '../../../shared/utils/download';

/**
 * «Pedir testimonio a un cliente»: picks one or more clients and sends them an e-mail (POST /emails)
 * with the link to /client/testimonial. Clients who already wrote theirs are left out.
 */
@Component({
  selector: 'app-testimonial-request-dialog',
  imports: [MatIconModule],
  template: `
    <div class="modal-backdrop" (click)="close()">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="tr-title" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <h2 id="tr-title">Pedir testimonio</h2>
          <button type="button" class="icon-btn" (click)="close()" aria-label="Cerrar" [disabled]="sending()"><mat-icon>close</mat-icon></button>
        </div>

        <div class="modal-body">
          <p class="lead">Les llega un email con el enlace para escribirlo desde su app. Tú decides después si sale en la web.</p>

          @if (loading()) {
            <div class="skeleton sk-list"></div>
          } @else if (loadError()) {
            <div class="alert error"><mat-icon>cloud_off</mat-icon><span>No se pudieron cargar tus clientes.</span></div>
          } @else if (candidates().length === 0) {
            <div class="alert info"><mat-icon>info</mat-icon><span>Todos tus clientes ya han escrito su testimonio.</span></div>
          } @else {
            <label class="search">
              <mat-icon aria-hidden="true">search</mat-icon>
              <input type="search" placeholder="Buscar cliente…" aria-label="Buscar cliente" autocomplete="off"
                     [value]="query()" (input)="query.set($any($event.target).value)" />
            </label>
            <ul class="opts" aria-label="Clientes sin testimonio">
              @for (c of filtered(); track c.id) {
                <li>
                  <label class="opt" [class.on]="picked().has(c.id)">
                    <input type="checkbox" [checked]="picked().has(c.id)" (change)="toggle(c.id)" />
                    <span class="av" aria-hidden="true">{{ initials(c) }}</span>
                    <span class="ot"><b>{{ c.firstName }} {{ c.lastName }}</b>@if (c.email) {<small>{{ c.email }}</small>}</span>
                  </label>
                </li>
              } @empty {
                <li class="none">Ningún cliente coincide con «{{ query() }}».</li>
              }
            </ul>
            @if (alreadyCount() > 0) {
              <p class="hint">{{ alreadyCount() === 1 ? '1 cliente ya tiene' : alreadyCount() + ' clientes ya tienen' }} testimonio y no sale en la lista.</p>
            }

            <div class="field">
              <label for="tr-subject">Asunto</label>
              <input id="tr-subject" type="text" maxlength="300" [value]="subject()" (input)="subject.set($any($event.target).value)" />
            </div>
            <div class="field">
              <label for="tr-body">Mensaje</label>
              <textarea id="tr-body" rows="7" maxlength="10000" [value]="body()" (input)="body.set($any($event.target).value)"></textarea>
              <span class="hint">Empieza con «Hola {{ '{' }}nombre{{ '}' }},». Deja el enlace para que puedan escribirlo.</span>
            </div>
          }
          @if (error()) {
            <div class="alert error" role="alert"><mat-icon>error</mat-icon><span>{{ error() }}</span></div>
          }
        </div>

        <div class="modal-foot">
          <button type="button" class="btn btn-outline" (click)="close()" [disabled]="sending()">Cancelar</button>
          <button type="button" class="btn btn-primary" (click)="send()" [disabled]="!canSend()">
            <mat-icon>send</mat-icon> {{ sending() ? 'Enviando…' : sendLabel() }}
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .modal-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
    .lead { margin: 0; font-size: .9rem; color: var(--text-muted); }
    .sk-list { height: 160px; border-radius: var(--radius-md); }
    .opts { list-style: none; margin: 0; padding: 2px; display: grid; gap: 6px; max-height: min(34vh, 280px); overflow-y: auto; overscroll-behavior: contain; }
    .opt {
      display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 10px; border-radius: 13px; cursor: pointer;
      border: 1px solid var(--border); background: var(--surface); transition: border-color .15s, background .15s;
    }
    .opt:hover { border-color: var(--border-strong); }
    .opt.on { border-color: var(--brand-400); background: var(--brand-50); }
    .opt input { accent-color: var(--brand); width: 18px; height: 18px; margin: 0; flex: none; }
    .av {
      width: 32px; height: 32px; border-radius: 10px; flex: none; display: grid; place-items: center;
      font-size: 11.5px; font-weight: 700; background: var(--brand-50); color: var(--brand-fg);
    }
    .opt.on .av { background: var(--surface); }
    .ot { flex: 1; min-width: 0; }
    .ot b { display: block; font-size: 13.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ot small { display: block; font-size: 12px; color: var(--text-subtle); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .search {
      display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 12px; cursor: text;
      border: 1px solid var(--border); background: var(--surface); color: var(--text-subtle);
    }
    .search:focus-within { border-color: var(--brand); box-shadow: var(--ring); }
    .search mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; font-size: 14px; color: var(--text); }
    .search input:focus-visible { box-shadow: none; }
    .none { padding: 10px; font-size: 13px; color: var(--text-muted); }
    .hint { margin: 0; font-size: 12px; color: var(--text-subtle); }
    .field { display: grid; gap: 6px; margin: 0; }
    .field textarea { resize: vertical; min-height: 120px; }
    @media (max-width: 640px) {
      .search { height: 44px; }
      .modal-foot .btn { flex: 1 1 auto; min-height: 44px; }
    }
  `,
})
export class TestimonialRequestDialog implements OnInit {
  private readonly clientsApi = inject(ClientService);
  private readonly emails = inject(EmailService);

  /** Clients who already wrote theirs (left out). */
  readonly excludeClientIds = input<number[]>([]);

  readonly closed = output<void>();
  /** Number of e-mails sent. */
  readonly sent = output<number>();

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly clients = signal<Client[]>([]);
  readonly picked = signal<Set<number>>(new Set());
  readonly query = signal('');
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);

  readonly subject = signal('¿Me cuentas qué tal te va? Tu opinión ayuda mucho');
  readonly body = signal(
    '¿Qué tal vas con el entrenamiento? Me ayudaría mucho que contaras tu experiencia en un testimonio: '
      + 'son dos minutos y lo leerán otras personas que están pensando en empezar.\n\n'
      + 'Puedes escribirlo desde tu app, en este enlace:\n'
      + `${typeof location !== 'undefined' ? location.origin : ''}/client/testimonial\n\n`
      + '¡Gracias!',
  );

  readonly candidates = computed(() => {
    const exclude = new Set(this.excludeClientIds());
    return this.clients()
      .filter((c) => !exclude.has(c.id))
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, 'es'));
  });

  readonly alreadyCount = computed(() => this.clients().length - this.candidates().length);

  readonly filtered = computed(() => {
    const q = normalize(this.query());
    return q ? this.candidates().filter((c) => normalize(`${c.firstName} ${c.lastName} ${c.email ?? ''}`).includes(q)) : this.candidates();
  });

  readonly canSend = computed(
    () => !this.sending() && this.picked().size > 0 && this.subject().trim().length > 0 && this.body().trim().length > 0,
  );

  readonly sendLabel = computed(() => {
    const n = this.picked().size;
    return n === 0 ? 'Enviar' : n === 1 ? 'Enviar a 1 cliente' : `Enviar a ${n} clientes`;
  });

  ngOnInit(): void {
    this.clientsApi.findAll().subscribe({
      next: (list) => {
        this.clients.set(list);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set(true);
        this.loading.set(false);
      },
    });
  }

  initials(c: Client): string {
    return `${c.firstName?.[0] ?? ''}${c.lastName?.[0] ?? ''}`.toUpperCase() || '?';
  }

  toggle(id: number): void {
    this.picked.update((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  send(): void {
    if (!this.canSend()) return;
    this.sending.set(true);
    this.error.set(null);
    this.emails
      .send({ clientIds: [...this.picked()], allActiveClients: false, subject: this.subject().trim(), body: this.body().trim() })
      .subscribe({
        next: (sent) => {
          this.sending.set(false);
          this.sent.emit(sent.length);
        },
        error: (err) => {
          this.sending.set(false);
          this.error.set(apiErrorMessage(err, 'No se pudo enviar el email.'));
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
