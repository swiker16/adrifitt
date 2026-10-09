import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { QuickNavService } from '../../../core/services/quick-nav.service';
import { DeviceSettings } from '../../../shared/components/device-settings';
import { PasswordCard } from '../../../shared/components/password-card';

/** Client settings: the same as the trainer's, without the bank account. */
@Component({
  selector: 'app-client-settings',
  imports: [DeviceSettings, MatIconModule, PasswordCard, RouterLink],
  template: `
    <div class="topbar">
      <div>
        <div class="page-title">Ajustes</div>
        <div class="subtitle">Tu contraseña y este dispositivo</div>
      </div>
    </div>
    <div class="content">
      <div class="settings">
        @if (mustChange()) {
          <div class="alert warn" role="alert">
            <mat-icon>key</mat-icon>
            <div>
              <strong>Estás usando una contraseña temporal. Cámbiala para continuar.</strong>
              <div>Hasta que la cambies no podrás entrar al resto de la app.</div>
            </div>
          </div>
        }

        <h2 class="settings-section">Seguridad</h2>
        <app-password-card [temporary]="mustChange()" (changed)="onChanged()" />

        @if (!mustChange()) {
          <h2 class="settings-section">App y dispositivo</h2>
          <section class="block quick-block">
            <div class="quick-row">
              <header class="block-head">
                <div class="ico"><mat-icon>call_to_action</mat-icon></div>
                <div>
                  <h3>Barra de accesos rápidos</h3>
                  <p>La barra de abajo con Panel, Rutina, Entreno, Dieta y Chat. Si la quitas, los tienes igual en el menú <mat-icon class="inline">menu</mat-icon>.</p>
                </div>
              </header>
              <input type="checkbox" class="switch" role="switch" aria-label="Mostrar la barra de accesos rápidos"
                     [checked]="quickNav.enabled()" (change)="quickNav.set($any($event.target).checked)" />
            </div>
          </section>
          <app-device-settings class="device-settings" />

          <h2 class="settings-section">Información</h2>
          <a routerLink="/datos-alimentos" class="block link-block">
            <header class="block-head">
              <div class="ico"><mat-icon>restaurant</mat-icon></div>
              <div>
                <h3>Acerca de los datos de alimentos</h3>
                <p>Open Food Facts (ODbL): de dónde salen los alimentos y los macros de tu dieta.</p>
              </div>
              <mat-icon class="chev" aria-hidden="true">chevron_right</mat-icon>
            </header>
          </a>
        }

        <!-- Log out (on phones with the bottom bar there is no side menu: it lives here) -->
        <button type="button" class="block link-block logout-block" (click)="logout()">
          <header class="block-head">
            <div class="ico"><mat-icon>logout</mat-icon></div>
            <div><h3>Cerrar sesión</h3></div>
          </header>
        </button>
      </div>
    </div>
  `,
  styleUrl: '../../trainer/settings/trainer-settings.scss',
  styles: `
    .logout-block { width: 100%; margin: 0; font: inherit; text-align: left; cursor: pointer; padding-top: 14px; padding-bottom: 14px; }
    .logout-block h3 { color: var(--danger-fg); }
    .logout-block .ico { background: var(--danger-bg); color: var(--danger-fg); }
  `,
})
export class ClientSettings {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly mustChange = this.auth.mustChangePassword;
  readonly quickNav = inject(QuickNavService);
  private readonly wasTemporary = this.auth.mustChangePassword();

  logout(): void {
    this.auth.logout();
  }

  onChanged(): void {
    if (this.wasTemporary) this.router.navigateByUrl('/client/dashboard');
  }
}
