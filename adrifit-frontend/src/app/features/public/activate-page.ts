import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { CONTACT_EMAIL } from '../../core/config/contact';
import { LeadService } from '../../core/services/lead.service';
import { NotifyService } from '../../core/services/notify.service';
import { isPasskeyCancel, PasskeyService } from '../../core/services/passkey.service';
import { snoozeSetupStep } from '../../shared/components/device-setup-prompt';
import { ActivationInfo } from '../../shared/models/lead.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { passwordChecks, passwordLevel } from '../../shared/utils/password-strength';
import { AuthShell } from './auth-shell';

/** "ok" / "bad" while typing the repeat; "empty" when sent without it; null when there is nothing to say. */
type Match = 'ok' | 'bad' | 'empty' | null;

/** What the button is waiting for. */
type Phase = 'activating' | 'passkey' | null;

/** Adri's words when he wrote nothing on accepting the request. */
const DEFAULT_MESSAGE = 'He revisado tu cuestionario. Activa tu cuenta y en tu panel verás tu rutina y tu dieta en cuanto estén listas.';

const INVALID_LINK = 'Este enlace no es válido o ya se ha usado. Si ya activaste tu cuenta, inicia sesión.';

/**
 * Link of the activation e-mail (mockup 57): a personal welcome from Adri with the steps done so far,
 * the username, a password with its strength and rules ticked while typing, and "Entrar con Face ID"
 * (on by default where the device has it): right after activating, the passkey is created with the
 * password just chosen, then the client panel opens.
 */
@Component({
  selector: 'app-activate-page',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, AuthShell],
  templateUrl: './activate-page.html',
  styleUrl: './activate-page.scss',
})
export class ActivatePage {
  private readonly leads = inject(LeadService);
  private readonly auth = inject(AuthService);
  private readonly passkeys = inject(PasskeyService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  readonly info = signal<ActivationInfo | null>(null);
  readonly loading = signal(true);
  /** The link can't be used (404 / 409 from the server). */
  readonly invalid = signal<string | null>(null);
  /** No answer from the server: the link may still be fine, so "Reintentar". */
  readonly loadFailed = signal<string | null>(null);

  readonly form = new FormGroup({
    password: new FormControl('', { nonNullable: true }),
    repeat: new FormControl('', { nonNullable: true }),
  });
  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  private readonly pw = computed(() => this.value().password ?? '');
  private readonly rep = computed(() => this.value().repeat ?? '');

  /** The form was sent once: errors show even if nothing was typed. */
  private readonly tried = signal(false);
  readonly phase = signal<Phase>(null);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);

  /** This device can create a passkey (Face ID, Touch ID, fingerprint, Windows Hello). */
  readonly canUseBiometric = signal(false);
  /** "Entrar con Face ID": on by default. */
  readonly useBiometric = signal(true);
  /** "Face ID", "Touch ID", "tu huella", "Windows Hello"… */
  readonly biometric = this.shortBiometricName();

  readonly contactHref = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Mi enlace para activar la cuenta no funciona')}`;

  private readonly stateTitle = viewChild<ElementRef<HTMLElement>>('stateTitle');
  private readonly passInput = viewChild<ElementRef<HTMLInputElement>>('passInput');
  private readonly repeatInput = viewChild<ElementRef<HTMLInputElement>>('repeatInput');

  /** "¡Bienvenida" / "¡Bienvenido" when the sex is known, "¡Bienvenido/a" otherwise. */
  readonly greeting = computed(() => {
    const sex = this.info()?.sex;
    return sex === 'MUJER' ? '¡Bienvenida' : sex === 'HOMBRE' ? '¡Bienvenido' : '¡Bienvenido/a';
  });
  readonly message = computed(() => this.info()?.welcomeMessage?.trim() || DEFAULT_MESSAGE);

  readonly checks = computed(() => passwordChecks(this.pw()));
  readonly level = computed(() => passwordLevel(this.pw()));
  readonly levelText = computed(() => {
    if (!this.pw()) return '';
    return ['Demasiado corta', 'Contraseña débil', 'Contraseña aceptable', 'Contraseña fuerte'][this.level()];
  });

  readonly match = computed<Match>(() => {
    const p = this.pw();
    const r = this.rep();
    if (!r) return this.tried() && p.length >= 8 ? 'empty' : null;
    if (r === p) return 'ok';
    // Still typing it: no red until it goes wrong (or the form was sent).
    return !this.tried() && p.startsWith(r) ? null : 'bad';
  });

  constructor() {
    this.passkeys.hasPlatformAuthenticator().then((ok) => this.canUseBiometric.set(ok));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(null);
    this.invalid.set(null);
    this.leads.activationInfo(this.token).subscribe({
      next: (i) => {
        this.info.set(i);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        const status = (err as { status?: number })?.status ?? 0;
        if (status === 0 || status >= 500) {
          this.loadFailed.set(status === 0
            ? 'No se pudo conectar con el servidor. Revisa tu conexión y vuelve a intentarlo.'
            : 'El servidor no responde ahora mismo. Vuelve a intentarlo en un momento.');
        } else {
          this.invalid.set(this.linkProblem(err, status));
        }
        this.focusTitle();
      },
    });
  }

  showPasswordError(): boolean {
    return this.tried() && this.pw().length < 8;
  }

  /** Enter in the first field goes to the second one while it's empty. */
  nextField(event: Event): void {
    if (this.pw() && !this.rep()) {
      event.preventDefault();
      this.repeatInput()?.nativeElement.focus();
    }
  }

  toggleBiometric(event: Event): void {
    this.useBiometric.set((event.target as HTMLInputElement).checked);
  }

  activate(): void {
    if (this.phase()) return;
    this.tried.set(true);
    this.error.set(null);
    const password = this.pw();
    if (password.length < 8) {
      this.passInput()?.nativeElement.focus();
      return;
    }
    if (password !== this.rep()) {
      this.repeatInput()?.nativeElement.focus();
      return;
    }
    this.phase.set('activating');
    this.leads.activate(this.token, password).subscribe({
      next: async (res) => {
        this.auth.completeLogin(res);
        if (this.canUseBiometric()) {
          if (this.useBiometric()) {
            await this.createPasskey(password);
          } else {
            // Switched off here: the panel's "¿Entrar con Face ID?" waits like after "Ahora no".
            snoozeSetupStep(res.userId, 'passkey', 7);
          }
        }
        this.router.navigateByUrl('/client/dashboard', { replaceUrl: true });
      },
      error: (err) => {
        this.phase.set(null);
        const status = (err as { status?: number })?.status ?? 0;
        if (status === 404 || status === 409) {
          // Used meanwhile (another tab) or expired: nothing to save here any more.
          this.invalid.set(this.linkProblem(err, status));
          this.focusTitle();
          return;
        }
        this.error.set(status === 0
          ? 'No se pudo conectar con el servidor. Revisa tu conexión.'
          : apiErrorMessage(err, 'No se pudo activar la cuenta. Inténtalo de nuevo.'));
      },
    });
  }

  /**
   * The account is already active and signed in: a passkey that can't be created never stops the way in.
   * Cancelled (or refused by the browser): the panel offers it again later with its own prompt.
   */
  private async createPasskey(password: string): Promise<void> {
    this.phase.set('passkey');
    try {
      await this.passkeys.register(password);
      this.notify.success(`¡Listo! La próxima vez entra con ${this.biometric}.`);
    } catch (err) {
      if (!isPasskeyCancel(err)) {
        this.notify.error(`Tu cuenta ya está activa, pero no hemos podido configurar ${this.biometric}. Puedes hacerlo en Ajustes.`);
      }
    }
  }

  /** 404: used or unknown (with the hint to sign in); 409: expired, as the server words it. */
  private linkProblem(err: unknown, status: number): string {
    return status === 404 ? INVALID_LINK : apiErrorMessage(err, INVALID_LINK);
  }

  private shortBiometricName(): string {
    const full = this.passkeys.biometricLabel();
    return full === 'la biometría de tu dispositivo' ? 'tu clave de acceso' : full.split(' o ')[0];
  }

  private focusTitle(): void {
    afterNextRender(() => this.stateTitle()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }
}
