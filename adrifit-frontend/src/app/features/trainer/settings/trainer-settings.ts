import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { NotifyService } from '../../../core/services/notify.service';
import { PaymentService } from '../../../core/services/payment.service';
import { DeviceSettings } from '../../../shared/components/device-settings';
import { PasswordCard } from '../../../shared/components/password-card';
import { LandingSpots } from './landing-spots';
import { apiErrorMessage } from '../../../shared/utils/download';

@Component({
  selector: 'app-trainer-settings',
  imports: [DeviceSettings, FormsModule, LandingSpots, MatIconModule, PasswordCard, RouterLink],
  template: `
    <div class="topbar">
      <div>
        <div class="page-title">Ajustes</div>
        <div class="subtitle">Tu cuenta para cobrar, tu contraseña y este dispositivo</div>
      </div>
    </div>
    <div class="content">
      <div class="settings">
        @if (mustChange()) {
          <div class="alert warn" role="alert">
            <mat-icon>key</mat-icon>
            <div>
              <strong>Estás usando la contraseña inicial de la cuenta. Cámbiala para continuar.</strong>
              <div>Hasta que la cambies no podrás entrar al resto de la app.</div>
            </div>
          </div>

          <h2 class="settings-section">Seguridad</h2>
          <app-password-card [temporary]="true" (changed)="onPasswordChanged()" />
        } @else {
          <h2 class="settings-section">Cobros</h2>
          <form class="block" (ngSubmit)="saveBank()" novalidate>
            <header class="block-head">
              <div class="ico"><mat-icon>account_balance</mat-icon></div>
              <div>
                <h3>Cuenta para transferencias</h3>
                <p>Tus clientes ven estos datos en su suscripción para pagarte.</p>
              </div>
            </header>
            @if (bankExample()) {
              <div class="alert info"><mat-icon>info</mat-icon><span>Ahora mismo tus clientes ven una cuenta de ejemplo. Pon la tuya y guarda.</span></div>
            }
            <div class="bank-fields">
              <div class="field">
                <label for="bank-holder">Titular</label>
                <input id="bank-holder" name="holder" [(ngModel)]="bankHolder" maxlength="120" autocomplete="name" />
              </div>
              <div class="field">
                <label for="bank-name">Banco (opcional)</label>
                <input id="bank-name" name="bankName" [(ngModel)]="bankName" maxlength="80" />
              </div>
              <div class="field full">
                <label for="bank-iban">IBAN</label>
                <input id="bank-iban" name="iban" [(ngModel)]="bankIban" maxlength="42" placeholder="ES00 0000 0000 0000 0000 0000"
                       autocapitalize="characters" inputmode="text" />
              </div>
            </div>
            @if (bankError()) { <div class="alert error"><mat-icon>error</mat-icon><span>{{ bankError() }}</span></div> }
            <button type="submit" class="btn btn-primary" [disabled]="bankSaving()">
              <mat-icon>save</mat-icon> {{ bankSaving() ? 'Guardando…' : 'Guardar cuenta' }}
            </button>
          </form>

          <h2 class="settings-section">Web pública</h2>
          <app-landing-spots />

          <h2 class="settings-section">Seguridad</h2>
          <app-password-card />

          <h2 class="settings-section">App y dispositivo</h2>
          <app-device-settings class="device-settings" [shareLink]="true" />

          <h2 class="settings-section">Información</h2>
          <a routerLink="/datos-alimentos" class="block link-block">
            <header class="block-head">
              <div class="ico"><mat-icon>restaurant</mat-icon></div>
              <div>
                <h3>Acerca de los datos de alimentos</h3>
                <p>Open Food Facts (ODbL): de dónde salen los alimentos y sus macros, y cómo descargarlos.</p>
              </div>
              <mat-icon class="chev" aria-hidden="true">chevron_right</mat-icon>
            </header>
          </a>
        }
      </div>
    </div>
  `,
  styleUrl: './trainer-settings.scss',
})
export class TrainerSettings {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly payments = inject(PaymentService);

  /** The account created on the first start has an initial password: nothing else until it is changed. */
  readonly mustChange = this.auth.mustChangePassword;
  private readonly wasTemporary = this.auth.mustChangePassword();

  // Bank account for transfers
  bankHolder = '';
  bankIban = '';
  bankName = '';
  readonly bankExample = signal(false);
  readonly bankSaving = signal(false);
  readonly bankError = signal<string | null>(null);

  constructor() {
    if (this.wasTemporary) return;
    this.loadBank();
  }

  onPasswordChanged(): void {
    if (this.wasTemporary) this.router.navigateByUrl('/trainer/dashboard');
  }

  private loadBank(): void {
    this.payments.bankDetails().subscribe({
      next: (b) => {
        this.bankExample.set(b.example);
        if (!b.example) {
          this.bankHolder = b.holder;
          this.bankIban = b.iban;
          this.bankName = b.bankName ?? '';
        }
      },
      error: (err) => this.bankError.set(apiErrorMessage(err, 'No se pudo cargar la cuenta para transferencias.')),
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
}
