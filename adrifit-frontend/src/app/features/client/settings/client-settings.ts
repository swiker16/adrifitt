import { DatePipe, Location } from '@angular/common';
import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { InstallService } from '../../../core/services/install.service';
import { PrivacyService, PrivacyStatus } from '../../../core/services/privacy.service';
import { isoDate, saveBlob } from '../../../shared/utils/download';
import { NotifyService } from '../../../core/services/notify.service';
import {
  isPasskeyAlreadyHere, isPasskeyCancel, Passkey, PasskeyPasswordError, PasskeyService,
} from '../../../core/services/passkey.service';
import { PushAvailability, PushService } from '../../../core/services/push.service';
import { QuickNavService } from '../../../core/services/quick-nav.service';
import { ThemeMode, ThemeService } from '../../../core/services/theme.service';
import { InstallButton } from '../../../shared/components/install-button';
import { PasswordCard } from '../../../shared/components/password-card';
import { ConfirmService } from '../../../core/services/confirm.service';

interface ThemeOption {
  mode: ThemeMode;
  label: string;
  title: string;
}

/**
 * Client settings: short rows grouped in Apariencia, Notificaciones, Seguridad and App, and "Cerrar
 * sesión" at the end. With the temporary password only Seguridad is shown and the password sheet
 * opens by itself (it can't be closed until the password is changed).
 */
@Component({
  selector: 'app-client-settings',
  imports: [DatePipe, InstallButton, MatIconModule, PasswordCard, RouterLink],
  templateUrl: './client-settings.html',
  styleUrl: './client-settings.scss',
  host: { '(document:keydown.escape)': 'onEscape()' },
})
export class ClientSettings implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly confirmer = inject(ConfirmService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly notify = inject(NotifyService);
  private readonly passkeyService = inject(PasskeyService);
  private readonly push = inject(PushService);
  readonly theme = inject(ThemeService);
  readonly quickNav = inject(QuickNavService);
  readonly installer = inject(InstallService);
  private readonly privacyService = inject(PrivacyService);

  // ── Privacidad y datos (GDPR) ──
  readonly privacy = signal<PrivacyStatus | null>(null);
  readonly exporting = signal(false);
  readonly deleteOpen = signal(false);
  readonly deleteReason = signal('');
  readonly deleting = signal(false);
  private readonly deleteRow = viewChild<ElementRef<HTMLElement>>('deleteRow');

  readonly mustChange = this.auth.mustChangePassword;
  private readonly wasTemporary = this.auth.mustChangePassword();
  readonly username = computed(() => this.auth.user()?.username ?? '');

  /** Opened from another screen of the app: "back" returns there (otherwise to Perfil, where the gear is). */
  private readonly canGoBack = !!(this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation)?.previousNavigation;

  // ── Apariencia ──
  readonly themes: ThemeOption[] = [
    { mode: 'light', label: 'Claro', title: 'Siempre claro' },
    { mode: 'system', label: 'Auto', title: 'Automático: como tu dispositivo' },
    { mode: 'dark', label: 'Oscuro', title: 'Siempre oscuro' },
  ];

  // ── Notificaciones ──
  /** "En este iPhone", "En este móvil"... */
  readonly deviceLabel = this.detectDeviceLabel();
  readonly availability = signal<PushAvailability>('unsupported');
  readonly subscribed = signal(false);
  readonly devices = signal(0);
  readonly pushBusy = signal(false);
  /** Other devices of the account with notifications on. */
  readonly otherDevices = computed(() => Math.max(0, this.devices() - (this.subscribed() ? 1 : 0)));

  // ── Seguridad: passkeys ──
  readonly pkSupported = this.passkeyService.isSupported();
  /** Short name for the row: "Entrar con Face ID". */
  readonly biometricShort = this.detectBiometric();
  readonly biometric = this.passkeyService.biometricLabel();
  readonly passkeys = signal<Passkey[]>([]);
  readonly pkLoaded = signal(false);
  readonly pkLoadError = signal(false);
  readonly pkBusy = signal(false);
  /** Turning the switch on: the server asks for the password before creating the passkey. */
  readonly asking = signal(false);
  readonly password = signal('');
  readonly passwordError = signal<string | null>(null);
  /** The passkey created on this device (its id is remembered on the device). */
  readonly devicePasskey = computed(() => {
    const ids = this.passkeyService.devicePasskeyIds();
    return this.passkeys().find((p) => ids.includes(p.id)) ?? null;
  });
  /** "Ver todas": there are passkeys besides this device's. */
  readonly hasOthers = computed(() => this.passkeys().length > (this.devicePasskey() ? 1 : 0));

  // ── Sheets ──
  /** "Cambiar contraseña" (opens by itself, and stays open, with the temporary password). */
  readonly passwordOpen = signal(this.auth.mustChangePassword());
  readonly listOpen = signal(false);
  private readonly passwordRow = viewChild<ElementRef<HTMLElement>>('passwordRow');
  private readonly listRow = viewChild<ElementRef<HTMLElement>>('listRow');

  ngOnInit(): void {
    this.loadPasskeys();
    this.refreshPush();
    if (!this.mustChange()) {
      this.privacyService.status().subscribe({ next: (s) => this.privacy.set(s), error: () => undefined });
    }
    if (this.passwordOpen()) this.focusSoon('pw-current');
  }

  back(): void {
    if (this.canGoBack) this.location.back();
    else this.router.navigateByUrl('/client/profile');
  }

  logout(): void {
    this.auth.logout();
  }

  // ── Apariencia ──

  /** Arrow keys move the choice inside the radio group (one tab stop for the group). */
  themeKey(event: KeyboardEvent, index: number): void {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + this.themes.length) % this.themes.length;
    this.theme.setMode(this.themes[next].mode);
    const group = (event.currentTarget as HTMLElement).parentElement;
    (group?.querySelectorAll<HTMLElement>('[role="radio"]')[next])?.focus();
  }

  // ── Notificaciones ──

  private async refreshPush(): Promise<void> {
    this.availability.set(this.push.availability());
    try {
      const status = await this.push.status();
      this.subscribed.set(status.subscribed && this.push.permission() === 'granted');
      this.devices.set(status.devices);
    } catch {
      /* offline: the switch shows what the browser knows */
    }
  }

  async togglePush(): Promise<void> {
    if (this.pushBusy()) return;
    this.pushBusy.set(true);
    try {
      if (this.subscribed()) {
        await this.push.disable();
        this.notify.success('Notificaciones desactivadas en este dispositivo');
      } else {
        await this.push.enable();
        this.notify.success('Notificaciones activadas');
      }
    } catch (err) {
      this.notify.error(err, 'No se pudieron cambiar las notificaciones. Revisa los permisos del navegador.');
    } finally {
      this.pushBusy.set(false);
      await this.refreshPush();
    }
  }

  async testPush(): Promise<void> {
    if (this.pushBusy()) return;
    this.pushBusy.set(true);
    try {
      const { delivered } = await this.push.sendTest();
      if (delivered > 0) this.notify.success('Notificación de prueba enviada');
      else this.notify.error('No se pudo entregar la notificación. Vuelve a activarlas.');
    } catch (err) {
      this.notify.error(err, 'No se pudo enviar la prueba.');
    } finally {
      this.pushBusy.set(false);
    }
  }

  // ── Seguridad: passkeys ──

  loadPasskeys(): void {
    this.pkLoadError.set(false);
    this.passkeyService.list().subscribe({
      next: (list) => {
        this.passkeys.set(list);
        this.pkLoaded.set(true);
      },
      error: () => {
        this.pkLoadError.set(true);
        this.pkLoaded.set(true);
      },
    });
  }

  /** On: asks for the password and creates the passkey. Off: deletes this device's passkey. */
  togglePasskey(): void {
    if (this.pkBusy()) return;
    const mine = this.devicePasskey();
    if (mine) {
      void this.removePasskey(mine, true);
    } else if (this.asking()) {
      this.cancelPasskey();
    } else {
      this.asking.set(true);
      this.password.set('');
      this.passwordError.set(null);
      this.focusSoon('pk-password');
    }
  }

  cancelPasskey(): void {
    this.asking.set(false);
    this.password.set('');
    this.passwordError.set(null);
  }

  async createPasskey(): Promise<void> {
    if (this.pkBusy()) return;
    if (!this.password()) {
      this.passwordError.set('Escribe tu contraseña.');
      return;
    }
    this.pkBusy.set(true);
    try {
      const created = await this.passkeyService.register(this.password());
      this.cancelPasskey();
      this.passkeys.update((list) => [created, ...list.filter((p) => p.id !== created.id)]);
      this.notify.success(`Passkey creada. Ya puedes entrar con ${this.biometric}.`);
    } catch (err) {
      if (err instanceof PasskeyPasswordError) {
        this.passwordError.set(err.message);
      } else if (isPasskeyAlreadyHere(err)) {
        this.cancelPasskey();
        this.notify.error('Este dispositivo ya tiene una passkey de tu cuenta (puede venir sincronizada de otro). La tienes en «Ver todas».');
      } else if (!isPasskeyCancel(err)) {
        this.notify.error(err, 'No se pudo crear la passkey.');
      }
    } finally {
      this.pkBusy.set(false);
    }
  }

  async removePasskey(p: Passkey, fromSwitch = false): Promise<void> {
    const question = fromSwitch
      ? `¿Dejar de entrar con ${this.biometricShort} en este dispositivo? Se eliminará la passkey «${p.name}» y entrarás con tu contraseña.`
      : `¿Eliminar la passkey «${p.name}»? Ya no podrás entrar con ella.`;
    if (!await this.confirmer.ask(question)) return;
    this.pkBusy.set(true);
    try {
      await firstValueFrom(this.passkeyService.delete(p.id));
      this.passkeys.update((list) => list.filter((x) => x.id !== p.id));
      this.notify.success('Passkey eliminada');
      if (this.listOpen() && this.passkeys().length === 0) this.closeList();
    } catch (err) {
      this.notify.error(err, 'No se pudo eliminar la passkey.');
    } finally {
      this.pkBusy.set(false);
    }
  }

  // ── Sheets ──

  openPassword(): void {
    this.passwordOpen.set(true);
    this.focusSoon('pw-current');
  }

  closePassword(): void {
    if (this.mustChange()) return;
    this.passwordOpen.set(false);
    this.passwordRow()?.nativeElement.focus();
  }

  onPasswordChanged(): void {
    this.passwordOpen.set(false);
    if (this.wasTemporary) this.router.navigateByUrl('/client/dashboard');
  }

  openList(): void {
    this.listOpen.set(true);
    this.focusSoon('pk-list-close');
  }

  closeList(): void {
    this.listOpen.set(false);
    this.listRow()?.nativeElement.focus();
  }

  /** Right of access / portability: ZIP with everything (art. 15 and 20 GDPR). */
  downloadData(): void {
    if (this.exporting()) return;
    this.exporting.set(true);
    this.privacyService.exportData().subscribe({
      next: (blob) => {
        saveBlob(blob, `mis-datos-adrifitt-${isoDate()}.zip`);
        this.exporting.set(false);
        this.notify.success('Descarga lista: revisa tus descargas');
      },
      error: async (err) => {
        this.exporting.set(false);
        // The error body comes as a Blob (responseType blob): read the server's message.
        let parsed: unknown = err;
        if (err?.error instanceof Blob) {
          try { parsed = { ...err, error: JSON.parse(await err.error.text()) }; } catch { /* keep the status */ }
        }
        this.notify.error(parsed, 'No se han podido descargar tus datos.');
      },
    });
  }

  openDelete(): void {
    this.deleteReason.set('');
    this.deleteOpen.set(true);
    this.focusSoon('del-reason');
  }

  closeDelete(): void {
    this.deleteOpen.set(false);
    this.deleteRow()?.nativeElement.focus();
  }

  /** Right to erasure: the trainer gets a task with the one-month deadline. */
  requestDeletion(): void {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.privacyService.requestDeletion(this.deleteReason()).subscribe({
      next: (s) => {
        this.privacy.set(s);
        this.deleting.set(false);
        this.deleteOpen.set(false);
        this.notify.success('Solicitud enviada. Te hemos mandado un email de confirmación.');
      },
      error: (err) => {
        this.deleting.set(false);
        this.notify.error(err, 'No se ha podido enviar la solicitud.');
      },
    });
  }

  onEscape(): void {
    if (this.deleteOpen()) this.closeDelete();
    else if (this.listOpen()) this.closeList();
    else if (this.passwordOpen()) this.closePassword();
  }

  private focusSoon(id: string): void {
    setTimeout(() => document.getElementById(id)?.focus());
  }

  private detectDeviceLabel(): string {
    if (this.installer.platform === 'ios') return /iPad|Macintosh/.test(navigator.userAgent) ? 'En este iPad' : 'En este iPhone';
    return this.installer.isMobile ? 'En este móvil' : 'En este ordenador';
  }

  private detectBiometric(): string {
    const ua = navigator.userAgent;
    if (this.installer.platform === 'ios') return 'Face ID';
    if (this.installer.platform === 'android') return 'tu huella';
    if (/Macintosh/.test(ua)) return 'Touch ID';
    if (/Windows/.test(ua)) return 'Windows Hello';
    return 'passkey';
  }
}
