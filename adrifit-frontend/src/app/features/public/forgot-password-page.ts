import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { CONTACT_EMAIL } from '../../core/config/contact';
import { InstallService } from '../../core/services/install.service';
import { isPasskeyCancel, PasskeyService } from '../../core/services/passkey.service';
import { apiErrorMessage } from '../../shared/utils/download';
import { mailApps } from '../../shared/utils/mail-apps';
import { AuthShell } from './auth-shell';

/** Seconds between links: the server allows 10 per hour from one connection (and 3 per account). */
const RESEND_SECONDS = 60;

interface Sent {
  /** What the user typed: e-mail or username (sent again by "Reenviar"). */
  id: string;
  /** Only when an e-mail was typed: a username says nothing about the address. */
  email: string | null;
  /** When the last link was asked for (ms). */
  at: number;
}

/** Something with an @ that is not an e-mail yet ("laura@gmail"): a typo, not a username. */
function emailShape(control: AbstractControl<string>): ValidationErrors | null {
  const v = (control.value ?? '').trim();
  return v.includes('@') && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? { emailShape: true } : null;
}

/**
 * "¿Has olvidado tu contraseña?" (mockup 55): e-mail or username → link by e-mail, with Face ID / huella as
 * a shortcut. Then "Revisa tu correo": open Gmail / Outlook, the steps, resend after 60 s and what the
 * e-mail looks like. Never says whether the account exists (the server always answers 202).
 */
@Component({
  selector: 'app-forgot-password-page',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, AuthShell],
  templateUrl: './forgot-password-page.html',
  styleUrl: './forgot-password-page.scss',
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly passkeys = inject(PasskeyService);
  private readonly install = inject(InstallService);
  private readonly injector = inject(Injector);

  readonly form = new FormGroup({
    id: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(255), emailShape] }),
  });
  /** The form was sent once: errors show even on untouched fields. */
  private readonly tried = signal(false);
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);

  readonly sent = signal<Sent | null>(null);
  private readonly now = signal(Date.now());
  private ticker: ReturnType<typeof setInterval> | null = null;
  readonly resending = signal(false);
  readonly resent = signal(false);
  readonly resendError = signal<string | null>(null);

  /** Face ID / huella: only where the browser supports passkeys. */
  readonly passkeySupported = this.passkeys.isSupported();
  /** "Face ID o Touch ID", "Windows Hello"… */
  readonly biometricFull = this.passkeys.biometricLabel();
  /** "Face ID", "tu huella", "Windows Hello"… for the button. */
  readonly biometricShort = this.biometricFull === 'la biometría de tu dispositivo'
    ? 'tu clave de acceso'
    : this.biometricFull.split(' o ')[0];
  readonly passkeyLoading = signal(false);

  /** "este móvil" / "este iPad" / "este ordenador": the link signs in where it is opened. */
  readonly thisDevice = this.install.deviceName === 'ordenador' ? 'este ordenador'
    : this.install.deviceName === 'iPad' ? 'este iPad' : 'este móvil';
  readonly contactHref = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('No puedo entrar en AdriFitt')}`;

  private readonly sentTitle = viewChild<ElementRef<HTMLElement>>('sentTitle');
  private readonly idInput = viewChild<ElementRef<HTMLInputElement>>('idInput');

  readonly apps = computed(() => {
    const s = this.sent();
    return s ? mailApps(s.email, this.install.platform) : [];
  });
  /** Seconds left before "Reenviar". */
  readonly wait = computed(() => {
    const s = this.sent();
    return s ? Math.max(0, RESEND_SECONDS - Math.floor((this.now() - s.at) / 1000)) : 0;
  });
  readonly countdown = computed(() => {
    const w = this.wait();
    return `${Math.floor(w / 60)}:${String(w % 60).padStart(2, '0')}`;
  });
  readonly ago = computed(() => {
    const s = this.sent();
    const minutes = s ? Math.floor((this.now() - s.at) / 60_000) : 0;
    if (minutes < 1) return 'hace un momento';
    return minutes < 60 ? `hace ${minutes} min` : 'hace más de 1 hora';
  });
  /** Time on the e-mail preview (when the last link was asked for). */
  readonly sentAt = computed(() => {
    const s = this.sent();
    return s ? new Date(s.at).toLocaleTimeString('es-ES', { hour: 'numeric', minute: '2-digit' }) : '';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopTicker());
  }

  showIdError(): boolean {
    const c = this.form.controls.id;
    return c.invalid && (c.touched || this.tried());
  }

  idError(): string {
    const e = this.form.controls.id.errors;
    if (e?.['required']) return 'Escribe tu email o tu usuario.';
    if (e?.['maxlength']) return 'Es demasiado largo: escribe solo tu email o tu usuario.';
    return 'Revisa el email: parece incompleto (por ejemplo, nombre@gmail.com).';
  }

  send(): void {
    if (this.sending()) return;
    this.tried.set(true);
    // Spaces typed before or after don't count ("  " is empty).
    const id = this.form.controls.id.value.trim();
    if (id !== this.form.controls.id.value) this.form.controls.id.setValue(id);
    if (this.form.invalid) {
      this.idInput()?.nativeElement.focus();
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    this.auth.requestPasswordReset(id).subscribe({
      next: () => {
        this.sending.set(false);
        this.resent.set(false);
        this.resendError.set(null);
        this.now.set(Date.now());
        this.sent.set({ id, email: id.includes('@') ? id : null, at: Date.now() });
        this.startTicker();
        this.focusAfterRender(() => this.sentTitle()?.nativeElement);
      },
      error: (err) => {
        this.sending.set(false);
        this.error.set(this.requestError(err));
      },
    });
  }

  /** "¿No te llega? Reenviar enlace" (after the countdown). */
  resend(): void {
    const s = this.sent();
    if (!s || this.wait() > 0 || this.resending()) return;
    this.resending.set(true);
    this.resent.set(false);
    this.resendError.set(null);
    this.auth.requestPasswordReset(s.id).subscribe({
      next: () => {
        this.resending.set(false);
        this.now.set(Date.now());
        this.sent.set({ ...s, at: Date.now() });
        this.resent.set(true);
      },
      error: (err) => {
        this.resending.set(false);
        this.resendError.set(this.requestError(err));
      },
    });
  }

  /** Back to the form with what was typed (a typo in the e-mail). */
  changeId(): void {
    this.sent.set(null);
    this.stopTicker();
    this.tried.set(false);
    this.error.set(null);
    this.focusAfterRender(() => this.idInput()?.nativeElement, true);
  }

  /** "Probar con Face ID": signs in with a passkey of this device. */
  async tryPasskey(): Promise<void> {
    if (this.passkeyLoading()) return;
    this.passkeyLoading.set(true);
    this.error.set(null);
    try {
      const res = await this.passkeys.signIn(false);
      this.auth.completeLogin(res);
      this.auth.redirectByRole();
    } catch (err) {
      if (!isPasskeyCancel(err)) this.error.set(this.passkeyError(err));
    } finally {
      this.passkeyLoading.set(false);
    }
  }

  private requestError(err: unknown): string {
    if ((err as { status?: number })?.status === 0) return 'No se pudo conectar con el servidor. Revisa tu conexión.';
    return apiErrorMessage(err, 'No se pudo enviar el enlace. Inténtalo de nuevo.');
  }

  private passkeyError(err: unknown): string {
    const status = (err as { status?: number })?.status;
    if (status === 401) return 'Este dispositivo no tiene una clave de acceso válida. Pide el enlace por email.';
    if (status === 0) return 'No se pudo conectar con el servidor.';
    return apiErrorMessage(err, 'No se pudo entrar con la clave de acceso. Pide el enlace por email.');
  }

  private startTicker(): void {
    if (this.ticker) return;
    this.ticker = setInterval(() => this.now.set(Date.now()), 1000);
  }

  private stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  /** After switching between the form and "Revisa tu correo": top of the page and the focus there. */
  private focusAfterRender(target: () => HTMLElement | undefined, select = false): void {
    afterNextRender(() => {
      window.scrollTo({ top: 0 });
      const el = target();
      el?.focus({ preventScroll: true });
      if (select && el instanceof HTMLInputElement) el.select();
    }, { injector: this.injector });
  }
}
