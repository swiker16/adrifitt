import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { PasswordResetInfo } from '../../shared/models/auth.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { passwordChecks, passwordLevel } from '../../shared/utils/password-strength';
import { AuthShell } from './auth-shell';

/** How long a link lasts (PasswordResetService.VALIDITY on the server). */
const VALIDITY_MS = 60 * 60_000;

/** "ok" / "bad" while typing the repeat; "empty" when sent without it; null when there is nothing to say. */
type Match = 'ok' | 'bad' | 'empty' | null;

/**
 * Link of the "¿Has olvidado tu contraseña?" e-mail (mockup 56): choose a new password and enter the app.
 * Minutes left on the link, the username (with copy), strength and rules ticked while typing, and whether
 * the repeat matches. The server ends every other session when the password changes (token version).
 */
@Component({
  selector: 'app-reset-password-page',
  imports: [ReactiveFormsModule, RouterLink, MatIconModule, AuthShell],
  templateUrl: './reset-password-page.html',
  styleUrl: './reset-password-page.scss',
})
export class ResetPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  readonly token = inject(ActivatedRoute).snapshot.paramMap.get('token') ?? '';
  readonly info = signal<PasswordResetInfo | null>(null);
  readonly loading = signal(true);
  /** The link can't be used (404 / 409 from the server): ask for a new one. */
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
  readonly sending = signal(false);
  readonly error = signal<string | null>(null);
  /** The server said the link expired while the page was open. */
  readonly expiredOnServer = signal(false);
  readonly show = signal(false);

  readonly canCopy = typeof navigator !== 'undefined' && !!navigator.clipboard?.writeText;
  readonly copied = signal(false);
  private copiedTimer: ReturnType<typeof setTimeout> | null = null;

  /** When the link stops working (this device's clock), or null when that clock can't be trusted. */
  private readonly deadline = signal<number | null>(null);
  private readonly now = signal(Date.now());
  private ticker: ReturnType<typeof setInterval> | null = null;

  private readonly stateTitle = viewChild<ElementRef<HTMLElement>>('stateTitle');
  private readonly passInput = viewChild<ElementRef<HTMLInputElement>>('passInput');
  private readonly repeatInput = viewChild<ElementRef<HTMLInputElement>>('repeatInput');

  readonly checks = computed(() => passwordChecks(this.pw()));
  readonly level = computed(() => passwordLevel(this.pw()));
  readonly levelText = computed(() => {
    if (!this.pw()) return '';
    return ['Demasiado corta', 'Contraseña débil', 'Contraseña aceptable', 'Contraseña fuerte'][this.level()];
  });
  readonly countText = computed(() => {
    const n = this.pw().length;
    if (!n) return '';
    return n === 1 ? '1 carácter' : `${n} caracteres`;
  });

  readonly match = computed<Match>(() => {
    const p = this.pw();
    const r = this.rep();
    if (!r) return this.tried() && p.length >= 8 ? 'empty' : null;
    if (r === p) return 'ok';
    // Still typing it: no red until it goes wrong (or the form was sent).
    return !this.tried() && p.startsWith(r) ? null : 'bad';
  });

  /** Whole minutes left (rounded up), 0 once expired, null without a trustworthy clock. */
  readonly minutesLeft = computed(() => {
    const d = this.deadline();
    return d === null ? null : Math.max(0, Math.ceil((d - this.now()) / 60_000));
  });
  readonly expired = computed(() => {
    const d = this.deadline();
    return d !== null && this.now() >= d;
  });
  readonly expiryText = computed(() => {
    const d = this.deadline();
    if (d === null) return '';
    const ms = d - this.now();
    return ms < 60_000 ? 'menos de 1 min' : `${this.minutesLeft()} min`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.stopTicker();
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
    });
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadFailed.set(null);
    this.invalid.set(null);
    this.auth.passwordResetInfo(this.token).subscribe({
      next: (i) => {
        this.info.set(i);
        this.startCountdown(i.expiresAt);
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
          this.invalid.set(apiErrorMessage(err, 'Este enlace no es válido o ya se ha usado. Pide uno nuevo.'));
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

  async copyUsername(username: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(username);
      this.copied.set(true);
      if (this.copiedTimer) clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), 2000);
    } catch {
      // Not allowed (permissions or an old browser): the username is on screen anyway.
    }
  }

  save(): void {
    if (this.sending()) return;
    this.tried.set(true);
    this.error.set(null);
    if (this.pw().length < 8) {
      this.passInput()?.nativeElement.focus();
      return;
    }
    if (this.pw() !== this.rep()) {
      this.repeatInput()?.nativeElement.focus();
      return;
    }
    this.sending.set(true);
    this.expiredOnServer.set(false);
    this.auth.resetPassword(this.token, this.pw()).subscribe({
      next: (res) => {
        this.stopTicker();
        this.auth.completeLogin(res);
        this.auth.redirectByRole();
      },
      error: (err) => {
        this.sending.set(false);
        const status = (err as { status?: number })?.status;
        if (status === 404) {
          // Used meanwhile (another tab) or unknown: nothing to save here any more.
          this.stopTicker();
          this.invalid.set(apiErrorMessage(err, 'Este enlace no es válido o ya se ha usado. Pide uno nuevo.'));
          this.focusTitle();
          return;
        }
        if (status === 409) this.expiredOnServer.set(true);
        this.error.set(status === 0
          ? 'No se pudo conectar con el servidor. Revisa tu conexión.'
          : apiErrorMessage(err, 'No se pudo guardar la contraseña. Inténtalo de nuevo.'));
      },
    });
  }

  /**
   * Counts down on this device's clock. A clock far off (the link would have more than an hour left, or
   * none although the server has just accepted it) would show nonsense, so then there is no countdown.
   */
  private startCountdown(expiresAt: string | null): void {
    const at = expiresAt ? Date.parse(expiresAt) : NaN;
    const left = at - Date.now();
    if (!Number.isFinite(left) || left <= 0 || left > VALIDITY_MS + 60_000) {
      this.deadline.set(null);
      return;
    }
    this.now.set(Date.now());
    this.deadline.set(at);
    this.stopTicker();
    this.ticker = setInterval(() => {
      this.now.set(Date.now());
      if (this.expired()) this.stopTicker();
    }, 10_000);
  }

  private stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
  }

  private focusTitle(): void {
    afterNextRender(() => this.stateTitle()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }
}
