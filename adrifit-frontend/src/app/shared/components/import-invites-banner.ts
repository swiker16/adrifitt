import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { ClientImportService } from '../../core/services/client-import.service';

/**
 * The «Enviar» notice: after an import the clients have their account but no email yet. While some
 * are waiting, Hoy and Clientes remind the trainer to review them and send the activation links.
 */
@Component({
  selector: 'app-import-invites-banner',
  imports: [RouterLink, MatIconModule],
  template: `
    @if (pending(); as n) {
      <div class="invites" role="status">
        <span class="ic" aria-hidden="true"><mat-icon>mark_email_unread</mat-icon></span>
        <div class="txt">
          <b>{{ n === 1 ? 'Tienes 1 cliente importado sin invitar' : 'Tienes ' + n + ' clientes importados sin invitar' }}</b>
          <span>Revisa que esté todo bien y envíales el correo para activar su cuenta.</span>
        </div>
        <a class="btn btn-primary btn-sm" routerLink="/trainer/clients/importar" fragment="invitaciones">
          <mat-icon aria-hidden="true">send</mat-icon>Revisar y enviar
        </a>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    .invites {
      display: flex; align-items: center; gap: 12px; margin-top: 16px; padding: 12px 14px 12px 12px;
      border: 1px solid var(--info-border); background: var(--info-bg); border-radius: var(--radius-md);
    }
    .ic { flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; background: var(--surface); color: var(--info-fg); }
    .ic mat-icon { font-size: 20px; width: 20px; height: 20px; }
    .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; font-size: 0.84375rem; color: var(--text-muted); }
    .txt b { color: var(--info-fg); font-weight: 700; }
    .btn { flex: none; white-space: nowrap; }
    @media (max-width: 560px) {
      .invites { flex-wrap: wrap; }
      .btn { width: 100%; justify-content: center; min-height: 44px; }
    }
  `,
})
export class ImportInvitesBanner implements OnInit {
  private readonly service = inject(ClientImportService);
  readonly pending = this.service.pending;

  ngOnInit(): void {
    this.service.refreshPending();
  }
}
