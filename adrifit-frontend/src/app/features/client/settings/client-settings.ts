import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { DeviceSettings } from '../../../shared/components/device-settings';
import { PasswordCard } from '../../../shared/components/password-card';

/** Client settings: the same as the trainer's, without the bank account. */
@Component({
  selector: 'app-client-settings',
  imports: [DeviceSettings, MatIconModule, PasswordCard],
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
          <app-device-settings class="device-settings" />
        }
      </div>
    </div>
  `,
  styleUrl: '../../trainer/settings/trainer-settings.scss',
})
export class ClientSettings {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly mustChange = this.auth.mustChangePassword;
  private readonly wasTemporary = this.auth.mustChangePassword();

  onChanged(): void {
    if (this.wasTemporary) this.router.navigateByUrl('/client/dashboard');
  }
}
