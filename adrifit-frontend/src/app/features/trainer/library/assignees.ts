import { Component, computed, input } from '@angular/core';
import { AssignedClient } from '../../../shared/models/library.model';
import { avatarTone } from './library';

/** Foot of a library card: avatars of the first clients (at most 3, then "+N") and "8 clientes" / "Sin asignar". */
@Component({
  selector: 'app-assignees',
  template: `
    @if (n() > 0) {
      <span class="avs" aria-hidden="true">
        @for (c of list(); track c.clientId) {
          <span class="av" [class]="tone(c.clientId)">{{ c.initials }}</span>
        }
        @if (more() > 0) { <span class="av more">+{{ more() }}</span> }
      </span>
      <span class="n">{{ n() }} {{ n() === 1 ? 'cliente' : 'clientes' }}</span>
    } @else {
      <span class="n">Sin asignar</span>
    }
  `,
  styles: `
    :host { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
    .avs { display: flex; }
    .av {
      --tone: var(--brand);
      width: 26px; height: 26px; border-radius: 9px; margin-left: -6px; flex: none; display: grid; place-items: center;
      border: 2px solid var(--surface);
      background: linear-gradient(135deg, color-mix(in srgb, var(--tone) 55%, var(--on-dark-1)), var(--tone));
      color: var(--on-dark-1); font-size: 0.625rem; font-weight: 700; letter-spacing: 0; line-height: 1;
    }
    .av:first-child { margin-left: 0; }
    .tone-violet { --tone: var(--violet); }
    .tone-info { --tone: var(--info); }
    .tone-success { --tone: var(--success); }
    .tone-danger { --tone: var(--danger); }
    .tone-brand { --tone: var(--brand); }
    .av.more { background: var(--ink-400); }
    .n { color: var(--text-muted); white-space: nowrap; }
  `,
})
export class Assignees {
  readonly clients = input<AssignedClient[] | undefined>([]);
  readonly count = input<number | undefined>(0);

  readonly list = computed(() => this.clients() ?? []);
  readonly n = computed(() => this.count() ?? 0);
  readonly more = computed(() => this.n() - this.list().length);
  readonly tone = avatarTone;
}
