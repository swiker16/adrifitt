import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { NotifyService } from '../../../core/services/notify.service';
import { PaymentService } from '../../../core/services/payment.service';
import { DeviceSettings } from '../../../shared/components/device-settings';
import { apiErrorMessage } from '../../../shared/utils/download';

@Component({
  selector: 'app-trainer-settings',
  imports: [DeviceSettings, FormsModule, MatIconModule],
  template: `
    <div class="topbar">
      <div>
        <div class="page-title">Ajustes</div>
        <div class="subtitle">Cuenta para cobrar, tu contraseña, apariencia, passkey y notificaciones de este dispositivo</div>
      </div>
    </div>
    <div class="content">
      <form class="panel password" (ngSubmit)="saveBank()" novalidate>
        <div class="panel-head"><h2><mat-icon>account_balance</mat-icon> Cuenta para transferencias</h2></div>
        <div class="pw-body">
          <p class="hint">Los clientes ven estos datos en su suscripción para pagarte por transferencia.</p>
          @if (bankExample()) {
            <div class="alert info"><mat-icon>info</mat-icon><span>Ahora mismo los clientes ven una cuenta de ejemplo. Pon la tuya y guarda.</span></div>
          }
          <div class="field">
            <label for="bank-holder">Titular</label>
            <input id="bank-holder" name="holder" [(ngModel)]="bankHolder" maxlength="120" autocomplete="name" />
          </div>
          <div class="field">
            <label for="bank-iban">IBAN</label>
            <input id="bank-iban" name="iban" [(ngModel)]="bankIban" maxlength="42" placeholder="ES00 0000 0000 0000 0000 0000" autocapitalize="characters" />
          </div>
          <div class="field">
            <label for="bank-name">Banco (opcional)</label>
            <input id="bank-name" name="bankName" [(ngModel)]="bankName" maxlength="80" />
          </div>
          @if (bankError()) { <div class="alert error"><mat-icon>error</mat-icon><span>{{ bankError() }}</span></div> }
          <button type="submit" class="btn btn-primary" [disabled]="bankSaving()">
            <mat-icon>save</mat-icon> {{ bankSaving() ? 'Guardando…' : 'Guardar cuenta' }}
          </button>
        </div>
      </form>

      <form class="panel password" (ngSubmit)="changePassword()" novalidate>
        <div class="panel-head"><h2><mat-icon>lock_reset</mat-icon> Cambiar contraseña</h2></div>
        <div class="pw-body">
          <input type="text" name="username" [value]="username" autocomplete="username" hidden />
          <div class="field">
            <label for="pw-current">Contraseña actual</label>
            <input id="pw-current" type="password" name="current" [(ngModel)]="current" autocomplete="current-password" />
          </div>
          <div class="field">
            <label for="pw-new">Nueva contraseña</label>
            <input id="pw-new" type="password" name="next" [(ngModel)]="next" autocomplete="new-password" minlength="8" />
            <span class="hint">Al menos 8 caracteres.</span>
          </div>
          <div class="field">
            <label for="pw-repeat">Repite la nueva contraseña</label>
            <input id="pw-repeat" type="password" name="repeat" [(ngModel)]="repeat" autocomplete="new-password" />
          </div>
          @if (error()) { <div class="alert error"><mat-icon>error</mat-icon><span>{{ error() }}</span></div> }
          <button type="submit" class="btn btn-primary" [disabled]="saving()">
            <mat-icon>lock_reset</mat-icon> {{ saving() ? 'Guardando…' : 'Cambiar contraseña' }}
          </button>
        </div>
      </form>

      <app-device-settings class="device-settings" [shareLink]="true" />
    </div>
  `,
  styleUrl: './trainer-settings.scss',
})
export class TrainerSettings {
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotifyService);
  private readonly payments = inject(PaymentService);

  // Bank account for transfers
  bankHolder = '';
  bankIban = '';
  bankName = '';
  readonly bankExample = signal(false);
  readonly bankSaving = signal(false);
  readonly bankError = signal<string | null>(null);

  constructor() {
    this.payments.bankDetails().subscribe({
      next: (b) => {
        this.bankExample.set(b.example);
        if (!b.example) {
          this.bankHolder = b.holder;
          this.bankIban = b.iban;
          this.bankName = b.bankName ?? '';
        }
      },
      error: () => {},
    });
  }

  saveBank(): void {
    this.bankError.set(null);
    if (!this.bankHolder.trim() || !this.bankIban.trim()) {
      this.bankError.set('Indica el titular y el IBAN.');
      return;
    }
    this.bankSaving.set(true);
    this.payments.updateBankDetails({ holder: this.bankHolder.trim(), iban: this.bankIban, bankName: this.bankName.trim() || null }).subscribe({
      next: (b) => {
        this.bankSaving.set(false);
        this.bankExample.set(b.example);
        this.bankIban = b.iban;
        this.notify.success('Cuenta guardada');
      },
      error: (err) => {
        this.bankSaving.set(false);
        this.bankError.set(apiErrorMessage(err, 'No se pudo guardar la cuenta.'));
      },
    });
  }

  readonly username = this.auth.user()?.username ?? '';
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  current = '';
  next = '';
  repeat = '';

  changePassword(): void {
    this.error.set(null);
    if (!this.current || !this.next) {
      this.error.set('Rellena la contraseña actual y la nueva.');
      return;
    }
    if (this.next.length < 8) {
      this.error.set('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (this.next !== this.repeat) {
      this.error.set('Las contraseñas nuevas no coinciden.');
      return;
    }
    this.saving.set(true);
    this.auth.changePassword({ currentPassword: this.current, newPassword: this.next }).subscribe({
      next: () => {
        this.saving.set(false);
        this.current = this.next = this.repeat = '';
        this.notify.success('Contraseña cambiada');
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo cambiar la contraseña.'));
      },
    });
  }
}
