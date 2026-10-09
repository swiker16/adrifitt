import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../../core/auth/auth.service';
import { DashboardService } from '../../../core/services/dashboard.service';
import { NotifyService } from '../../../core/services/notify.service';
import { PaymentService } from '../../../core/services/payment.service';
import { DeviceSettings } from '../../../shared/components/device-settings';
import { PasswordCard } from '../../../shared/components/password-card';
import { LandingSpots } from './landing-spots';
import { MeResponse } from '../../../shared/models/auth.model';
import { BankDetails } from '../../../shared/models/payment.model';
import { apiErrorMessage } from '../../../shared/utils/download';
import { formatIban, ibanState, normalizeIban } from './iban';

/**
 * Trainer settings: the account card on top and three columns (Cobros, Seguridad, App y dispositivo).
 * Each card saves on its own and shows its own error.
 */
@Component({
  selector: 'app-trainer-settings',
  imports: [DeviceSettings, LandingSpots, MatIconModule, PasswordCard, RouterLink],
  templateUrl: './trainer-settings.html',
  styleUrl: './trainer-settings.scss',
})
export class TrainerSettings {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotifyService);
  private readonly payments = inject(PaymentService);
  private readonly dashboard = inject(DashboardService);

  /** The account created on the first start has an initial password: nothing else until it is changed. */
  readonly mustChange = this.auth.mustChangePassword;
  private readonly wasTemporary = this.auth.mustChangePassword();
  /** Test space: sees only test clients and can't change the bank account (the server refuses it). */
  readonly isTest = this.auth.isTestAccount;

  // ── Account card ───────────────────────────────────────────────────────
  readonly me = signal<MeResponse | null>(null);
  readonly passkeyCount = signal<number | null>(null);
  readonly activeClients = signal<number | null>(null);
  readonly username = computed(() => this.me()?.username ?? this.auth.user()?.username ?? '');
  readonly displayName = computed(() => {
    const first = this.me()?.firstName?.trim();
    if (first) return first;
    const u = this.username();
    return u ? u.charAt(0).toUpperCase() + u.slice(1) : 'Entrenador';
  });
  readonly initials = computed(() => {
    const parts = this.displayName().split(/\s+/).filter(Boolean);
    const s = parts.length > 1 ? parts[0][0] + parts[1][0] : this.displayName().slice(0, 2);
    return s.toUpperCase();
  });
  readonly accessLabel = computed(() => {
    const n = this.passkeyCount() ?? this.me()?.passkeys ?? 0;
    return n === 0 ? 'Solo contraseña' : `Contraseña + ${n} passkey${n === 1 ? '' : 's'}`;
  });

  // ── Bank account for transfers ─────────────────────────────────────────
  readonly bankHolder = signal('');
  readonly bankIban = signal('');
  readonly bankName = signal('');
  readonly bankLoading = signal(true);
  readonly bankExample = signal(false);
  readonly bankSaving = signal(false);
  readonly bankError = signal<string | null>(null);
  /** The IBAN field lost the focus once (or the form was sent): show its error. */
  readonly ibanTouched = signal(false);
  /** What the server has: compared with the fields to know if there are unsaved changes. */
  private readonly saved = signal<{ holder: string; iban: string; bankName: string } | null>(null);
  /** The example account clients see until the trainer saves one. */
  private readonly example = signal<BankDetails | null>(null);

  readonly ibanStatus = computed(() => ibanState(this.bankIban()));
  readonly dirty = computed(() => {
    const s = this.saved();
    const now = { holder: this.bankHolder().trim(), iban: normalizeIban(this.bankIban()), bankName: this.bankName().trim() };
    if (!s) return !!(now.holder || now.iban || now.bankName);
    return s.holder !== now.holder || s.iban !== now.iban || s.bankName !== now.bankName;
  });
  /** "Así lo ve tu cliente": what clients will see (the fields; the example while they are empty). */
  readonly preview = computed(() => {
    const iban = normalizeIban(this.bankIban());
    const holder = this.bankHolder().trim();
    if (!iban && !holder && this.example()) {
      const e = this.example()!;
      return { iban: e.iban, holder: e.holder, bankName: e.bankName };
    }
    return { iban: iban ? formatIban(iban) : 'ES·· ···· ···· ···· ···· ····', holder: holder || '—', bankName: this.bankName().trim() || null };
  });

  constructor() {
    if (this.wasTemporary) return;
    this.auth.me().subscribe({ next: (m) => this.me.set(m), error: () => undefined });
    if (!this.isTest()) {
      this.dashboard.getTrainerDashboard().subscribe({ next: (d) => this.activeClients.set(d.activeClients ?? null), error: () => undefined });
    }
    this.loadBank();
  }

  onPasswordChanged(): void {
    if (this.wasTemporary) this.router.navigateByUrl('/trainer/dashboard');
  }

  logout(): void {
    this.auth.logout();
  }

  private loadBank(): void {
    this.bankLoading.set(true);
    this.payments.bankDetails().subscribe({
      next: (b) => {
        this.bankLoading.set(false);
        this.applyBank(b);
      },
      error: (err) => {
        this.bankLoading.set(false);
        this.bankError.set(apiErrorMessage(err, 'No se pudo cargar la cuenta para transferencias.'));
      },
    });
  }

  private applyBank(b: BankDetails): void {
    this.bankExample.set(b.example);
    if (b.example) {
      this.example.set(b);
      this.saved.set(null);
      return;
    }
    this.example.set(null);
    this.bankHolder.set(b.holder);
    this.bankIban.set(formatIban(b.iban));
    this.bankName.set(b.bankName ?? '');
    this.saved.set({ holder: b.holder.trim(), iban: normalizeIban(b.iban), bankName: (b.bankName ?? '').trim() });
  }

  onIbanInput(el: HTMLInputElement): void {
    const atEnd = el.selectionStart === el.value.length;
    const upper = el.value.toUpperCase();
    // Groups of four while typing at the end; in the middle only upper case (keeps the cursor in place).
    const value = atEnd ? formatIban(upper) : upper;
    if (value !== el.value) {
      const pos = el.selectionStart;
      el.value = value;
      if (!atEnd && pos !== null) el.setSelectionRange(pos, pos);
    }
    this.bankIban.set(value);
    this.bankError.set(null);
  }

  onIbanBlur(): void {
    this.ibanTouched.set(true);
    if (this.bankIban()) this.bankIban.set(formatIban(this.bankIban()));
  }

  saveBank(): void {
    if (this.isTest() || this.bankSaving()) return;
    this.bankError.set(null);
    this.ibanTouched.set(true);
    if (!this.bankHolder().trim() || !normalizeIban(this.bankIban())) {
      this.bankError.set('Indica el titular y el IBAN.');
      return;
    }
    if (this.ibanStatus() !== 'valid') {
      document.getElementById('bank-iban')?.focus();
      return;
    }
    this.bankSaving.set(true);
    this.payments
      .updateBankDetails({ holder: this.bankHolder().trim(), iban: normalizeIban(this.bankIban()), bankName: this.bankName().trim() || null })
      .subscribe({
        next: (b) => {
          this.bankSaving.set(false);
          this.applyBank(b);
          this.notify.success('Cuenta guardada');
        },
        error: (err) => {
          this.bankSaving.set(false);
          this.bankError.set(apiErrorMessage(err, 'No se pudo guardar la cuenta.'));
        },
      });
  }
}
