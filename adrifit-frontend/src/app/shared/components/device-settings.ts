import { DatePipe } from '@angular/common';
import { Component, ElementRef, OnInit, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/services/notify.service';
import { isPasskeyCancel, Passkey, PasskeyPasswordError, PasskeyService } from '../../core/services/passkey.service';
import { PushAvailability, PushService } from '../../core/services/push.service';
import { ThemeToggle } from './theme-toggle';
import { InstallButton } from './install-button';
import { InstallService } from '../../core/services/install.service';
import { ConfirmService } from '../../core/services/confirm.service';

/** The cards this component can show, in the order they are listed. */
export type DevicePart = 'theme' | 'app' | 'passkeys' | 'push';

const DAY = 24 * 60 * 60 * 1000;

/** Device icon from the passkey name ("iPhone · Safari", "Mac · Chrome", "Windows · Edge"...). */
export function passkeyIcon(name: string): string {
  const n = name.toLowerCase();
  if (/ipad|tablet/.test(n)) return 'tablet_mac';
  if (/iphone|android|pixel|galaxy|móvil|movil|phone/.test(n)) return 'smartphone';
  if (/mac/.test(n)) return 'laptop_mac';
  if (/windows|linux|portátil|portatil|ordenador|laptop|pc/.test(n)) return 'laptop_windows';
  return 'devices';
}

/** "Apariencia", "La app", "Passkeys" and "Notificaciones" cards of the settings screens. */
@Component({
  selector: 'app-device-settings',
  imports: [MatIconModule, DatePipe, ThemeToggle, InstallButton],
  template: `
    @for (part of parts(); track part) {
      @switch (part) {
        @case ('theme') {
          <section class="block" aria-labelledby="ds-theme">
            <header class="block-head">
              <div class="ico t-violet"><mat-icon>contrast</mat-icon></div>
              <div>
                <h3 id="ds-theme">Apariencia</h3>
                <p>Claro, oscuro o como tu dispositivo.</p>
              </div>
            </header>
            <app-theme-toggle />
          </section>
        }

        @case ('app') {
          <section class="block" aria-labelledby="ds-app">
            <header class="block-head">
              <div class="ico"><mat-icon>install_mobile</mat-icon></div>
              <div>
                <h3 id="ds-app">La app</h3>
                <p>AdriFitt en tu pantalla de inicio, como una app más.</p>
              </div>
            </header>
            @if (installer.installed()) {
              <p class="ok-line"><mat-icon>check_circle</mat-icon> Instalada en {{ installer.isMobile ? 'este móvil' : 'este ordenador' }}</p>
            } @else {
              <app-install-button variant="primary" [small]="true" [label]="installer.isMobile ? 'Descargar la app' : 'Descargar en el móvil'" />
            }
            @if (shareLink()) {
              <div class="share">
                <span class="share-label" id="ds-share">Enlace de descarga para tus clientes</span>
                <div class="share-row" role="group" aria-labelledby="ds-share">
                  <code [title]="appLink">{{ shortLink }}</code>
                  <button type="button" class="ib" (click)="copyLink()" aria-label="Copiar enlace" title="Copiar"><mat-icon>content_copy</mat-icon></button>
                  @if (canShare) {
                    <button type="button" class="ib" (click)="shareApp()" aria-label="Compartir enlace" title="Compartir"><mat-icon>share</mat-icon></button>
                  }
                  <button type="button" class="ib" (click)="openQr($event)" aria-label="Ver código QR" title="Código QR" aria-haspopup="dialog">
                    <mat-icon>qr_code_2</mat-icon>
                  </button>
                </div>
              </div>
            }
          </section>
        }

        @case ('passkeys') {
          <section class="block" aria-labelledby="ds-pk">
            <header class="block-head">
              <div class="ico t-success"><mat-icon>fingerprint</mat-icon></div>
              <div>
                <h3 id="ds-pk">Passkeys</h3>
                <p>Entra con {{ biometric }} en lugar de tu contraseña.</p>
              </div>
            </header>

            @if (!supported) {
              <p class="muted">Este navegador no admite passkeys.</p>
            } @else {
              @if (passkeys().length === 0) {
                <p class="muted">Aún no tienes ninguna passkey.</p>
              } @else {
                <ul class="list" aria-label="Tus passkeys">
                  @for (p of passkeys(); track p.id) {
                    <li>
                      <mat-icon class="kind" aria-hidden="true">{{ icon(p.name) }}</mat-icon>
                      <div class="meta">
                        <strong><span class="nm">{{ p.name }}</span>@if (p.synced) { <span class="pill">Sincronizada</span> }</strong>
                        <span>
                          Creada {{ p.createdAt | date: (sameYear(p.createdAt) ? 'd MMM' : 'd MMM y') }}
                          · {{ p.lastUsedAt ? 'usada ' + used(p.lastUsedAt) : 'sin usar todavía' }}
                        </span>
                      </div>
                      <button type="button" class="ib del" (click)="remove(p)" [attr.aria-label]="'Eliminar la passkey ' + p.name" title="Eliminar">
                        <mat-icon>delete</mat-icon>
                      </button>
                    </li>
                  }
                </ul>
              }
              @if (asking()) {
                <!-- The server asks for the password: a session alone can't add a passkey to the account. -->
                <form class="confirm" (submit)="$event.preventDefault(); addPasskey()">
                  <input type="text" name="username" autocomplete="username" [value]="username()" hidden readonly />
                  <div class="field">
                    <label for="pk-password">Tu contraseña</label>
                    <input id="pk-password" #pkPassword type="password" name="password" autocomplete="current-password"
                           [attr.aria-invalid]="!!passwordError()" aria-describedby="pk-password-msg"
                           [value]="password()" (input)="password.set(pkPassword.value); passwordError.set(null)" />
                    @if (passwordError()) {
                      <span class="err" id="pk-password-msg">{{ passwordError() }}</span>
                    } @else {
                      <span class="hint" id="pk-password-msg">Confirma que eres tú antes de crear la passkey.</span>
                    }
                  </div>
                  <div class="confirm-actions">
                    <button type="submit" class="btn btn-primary btn-sm" [disabled]="busy()">
                      <mat-icon>fingerprint</mat-icon> {{ busy() ? 'Un momento…' : 'Crear passkey' }}
                    </button>
                    <button type="button" class="btn btn-light btn-sm" (click)="cancelPasskey()" [disabled]="busy()">Cancelar</button>
                  </div>
                </form>
              } @else {
                <button type="button" class="btn btn-outline add" (click)="startPasskey()" [disabled]="busy()">
                  <mat-icon>add</mat-icon> Añadir passkey en este dispositivo
                </button>
              }
            }
          </section>
        }

        @case ('push') {
          <section class="block" aria-labelledby="ds-push">
            <header class="block-head">
              <div class="ico t-info"><mat-icon>notifications_active</mat-icon></div>
              <div>
                <h3 id="ds-push">Notificaciones</h3>
                <p>Mensajes, seguimientos, vídeos y pagos al instante.</p>
              </div>
            </header>

            @switch (availability()) {
              @case ('unsupported') {
                <p class="muted">Las notificaciones no están disponibles aquí. Usa la app instalada o un navegador compatible (Chrome, Edge, Firefox, Safari 16.4+).</p>
              }
              @case ('ios-needs-install') {
                <p class="muted">En iPhone/iPad primero añade AdriFitt a la pantalla de inicio (<mat-icon class="inline">ios_share</mat-icon> Compartir → «Añadir a pantalla de inicio») y ábrela desde el icono.</p>
              }
              @case ('denied') {
                <p class="muted">Has bloqueado las notificaciones para AdriFitt. Actívalas desde los ajustes del navegador o del sistema.</p>
              }
              @default {
                <div class="toggle-row">
                  <div class="tr-t">
                    <strong id="ds-push-state">{{ subscribed() ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo' }}</strong>
                    @if (devices() > 0) { <span class="small">{{ devices() }} dispositivo{{ devices() === 1 ? '' : 's' }} con avisos</span> }
                  </div>
                  <button type="button" class="switch" role="switch" [attr.aria-checked]="subscribed()" [class.on]="subscribed()"
                          (click)="togglePush()" [disabled]="busy()" aria-label="Notificaciones en este dispositivo">
                    <span></span>
                  </button>
                </div>
                @if (subscribed()) {
                  <button type="button" class="btn btn-outline btn-sm test" (click)="test()" [disabled]="busy()">
                    <mat-icon>send</mat-icon> Enviar notificación de prueba
                  </button>
                }
              }
            }
          </section>
        }
      }
    }

    <!-- Native modal dialog: top layer (above the page, whatever its containers), Escape and focus for free. -->
    <dialog #qrDialog class="qr-dialog" aria-labelledby="qr-title" (close)="onQrClosed()" (click)="$event.target === qrDialog && closeQr()">
      @if (qrOpen()) {
        <div class="modal qr-modal">
          <div class="modal-head">
            <h2 id="qr-title">Código QR de la app</h2>
            <button type="button" class="modal-close" (click)="closeQr()" aria-label="Cerrar"><mat-icon>close</mat-icon></button>
          </div>
          <div class="modal-body qr-body">
            <p class="muted">Tus clientes lo escanean con la cámara del móvil y llegan a la página para descargar AdriFitt.</p>
            @if (qr(); as src) {
              <img [src]="src" width="220" height="220" alt="Código QR con el enlace de descarga de AdriFitt" />
            } @else if (qrError()) {
              <div class="alert error"><mat-icon>error</mat-icon><span>No se pudo crear el código QR.</span></div>
            } @else {
              <div class="qr-ph skeleton" aria-label="Creando el código QR"></div>
            }
            <code>{{ appLink }}</code>
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-light btn-sm" (click)="closeQr()">Cerrar</button>
            @if (qr(); as src) {
              <a class="btn btn-primary btn-sm" [href]="src" download="adrifitt-qr.png"><mat-icon>download</mat-icon> Descargar</a>
            }
          </div>
        </div>
      }
    </dialog>
  `,
  styles: `
    :host { display: grid; gap: 12px; align-content: start; min-width: 0; }
    .block { min-width: 0; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-sm); }
    .block-head { display: flex; gap: 10px; align-items: flex-start; }
    .block-head h3 { margin: 0; font-size: 14.5px; }
    .block-head p { margin: 1px 0 0; color: var(--text-muted); font-size: 12px; line-height: 1.35; }
    .ico { width: 34px; height: 34px; border-radius: 11px; display: grid; place-items: center; background: var(--brand-50); color: var(--brand); flex-shrink: 0; }
    .ico mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .ico.t-violet { background: var(--violet-bg); color: var(--violet); }
    .ico.t-success { background: var(--success-bg); color: var(--success); }
    .ico.t-info { background: var(--info-bg); color: var(--info); }
    .muted { color: var(--text-muted); margin: 0; font-size: 12.5px; line-height: 1.5; }
    .small { display: block; font-size: 11.5px; color: var(--text-subtle); }
    .inline { font-size: 16px; width: 16px; height: 16px; vertical-align: -3px; }

    /* Passkeys */
    .list { list-style: none; margin: 0; padding: 0; display: grid; }
    .list li { display: grid; grid-template-columns: 30px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--border); }
    .list li:last-child { border-bottom: 1px solid var(--border); }
    .kind { color: var(--text-muted); font-size: 20px; width: 20px; height: 20px; }
    .meta { min-width: 0; display: grid; }
    .meta strong { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; font-weight: 600; }
    .meta .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .meta > span { color: var(--text-subtle); font-size: 11.5px; }
    .pill { flex-shrink: 0; padding: 1px 6px; border-radius: 999px; background: var(--info-bg); color: var(--info-fg); font-size: 10.5px; font-weight: 600; }
    .ib {
      width: 28px; height: 28px; border-radius: 9px; display: grid; place-items: center; flex-shrink: 0; padding: 0;
      border: 0; background: transparent; color: var(--text-subtle); cursor: pointer; transition: background .15s, color .15s;
    }
    .ib mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .ib:hover { background: var(--ink-100); color: var(--text); }
    .ib.del:hover { background: var(--danger-bg); color: var(--danger-fg); }
    .add { width: 100%; white-space: normal; border-radius: 11px; min-height: 38px; padding: 6px 12px; font-size: 13px; }
    .add mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .confirm { display: grid; gap: 10px; }
    .confirm .field { gap: 4px; }
    .confirm .field label { font-size: 11.5px; color: var(--text-muted); }
    .confirm .field input { min-height: 40px; padding: 8px 11px; border-radius: 11px; font-size: 13px; box-shadow: none; border-color: var(--border); }
    .confirm-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn-sm { border-radius: 10px; }

    /* Notifications */
    .toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; }
    .tr-t { min-width: 0; }
    .tr-t strong { font-weight: 600; }
    .switch {
      width: 36px; height: 21px; border-radius: 99px; border: 0; padding: 0; background: var(--ink-200); position: relative;
      cursor: pointer; transition: background .2s; flex-shrink: 0;
    }
    /* Bigger touch area than the drawing */
    .switch::before { content: ''; position: absolute; inset: -12px -6px; }
    .switch span { position: absolute; top: 2px; left: 2px; width: 17px; height: 17px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .25); transition: transform .2s; }
    .switch.on { background: var(--success); }
    .switch.on span { transform: translateX(15px); }
    .switch:disabled { opacity: .6; cursor: default; }
    .test { align-self: flex-start; max-width: 100%; white-space: normal; text-align: left; min-height: 32px; padding: 4px 10px; font-size: 12.5px; }

    /* The app */
    /* app-install-button is display: contents: its button is a child of the card */
    .block ::ng-deep app-install-button > .btn { align-self: flex-start; max-width: 100%; }
    .ok-line { display: flex; align-items: center; gap: 6px; margin: 0; color: var(--success-fg); font-size: 12.5px; }
    .ok-line mat-icon { color: var(--success); font-size: 17px; width: 17px; height: 17px; }
    .share { display: grid; gap: 4px; }
    .share-label { font-size: 11.5px; font-weight: 600; color: var(--text-muted); }
    .share-row { display: flex; align-items: center; gap: 2px; min-width: 0; height: 38px; padding: 0 4px 0 11px; border: 1px solid var(--border); border-radius: 11px; }
    .share-row code {
      flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12.5px; color: var(--text-muted);
    }

    /* QR */
    .qr-dialog { padding: 0; border: 0; background: transparent; color: var(--text); width: calc(100% - 32px); max-width: 380px; overflow: visible; }
    .qr-dialog::backdrop { background: var(--backdrop); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
    .qr-modal { max-width: none; }
    .qr-body { display: grid; justify-items: center; gap: 12px; text-align: center; }
    .qr-body img, .qr-ph { width: 220px; height: 220px; border-radius: 14px; background: #fff; padding: 8px; border: 1px solid var(--border); }
    .qr-body code { font-size: 12.5px; color: var(--brand-fg); word-break: break-all; }

    @media (max-width: 640px) {
      .ib { width: 44px; height: 44px; border-radius: 12px; }
      .share-row { height: 48px; }
      .add, .test, .confirm-actions .btn { min-height: 44px; }
      .block ::ng-deep app-install-button > .btn { min-height: 44px; }
      .confirm .field input { min-height: 44px; font-size: 16px; }
      .list li { padding: 4px 0; }
      .qr-dialog { margin: auto 0 0; width: 100%; max-width: 100%; }
    }
  `,
})
export class DeviceSettings implements OnInit {
  private readonly passkeyService = inject(PasskeyService);
  private readonly confirmer = inject(ConfirmService);
  private readonly auth = inject(AuthService);
  private readonly push = inject(PushService);
  private readonly notify = inject(NotifyService);
  readonly installer = inject(InstallService);

  /** Which cards to show, in this order. */
  readonly parts = input<DevicePart[]>(['theme', 'app', 'passkeys', 'push']);
  /** Trainer: show the download link to share with clients. */
  readonly shareLink = input(false);
  /** Number of passkeys after loading, adding or removing one. */
  readonly passkeysChange = output<number>();

  readonly appLink = this.installer.appLink();
  /** "adrifitt.com/app": the link without the protocol. */
  readonly shortLink = this.appLink.replace(/^https?:\/\//, '');
  readonly canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  private readonly qrDialog = viewChild<ElementRef<HTMLDialogElement>>('qrDialog');
  readonly qrOpen = signal(false);
  readonly qr = signal<string | null>(null);
  readonly qrError = signal(false);

  async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.appLink);
      this.notify.success('Enlace copiado. Pégalo en WhatsApp, un email o tu bio de Instagram.');
    } catch {
      this.notify.error('No se pudo copiar. Mantén pulsado el enlace para copiarlo.');
    }
  }

  async shareApp(): Promise<void> {
    try {
      await navigator.share({ title: 'AdriFitt', text: 'Descarga la app de AdriFitt para seguir tu entrenamiento:', url: this.appLink });
    } catch {
      /* cancelled */
    }
  }

  private qrOpener: HTMLElement | null = null;

  async openQr(event?: Event): Promise<void> {
    this.qrOpener = (event?.currentTarget as HTMLElement | null) ?? null;
    this.qrOpen.set(true);
    const dialog = this.qrDialog()?.nativeElement;
    if (dialog && !dialog.open) {
      dialog.showModal();
      setTimeout(() => dialog.querySelector<HTMLElement>('.modal-close')?.focus());
    }
    if (this.qr()) return;
    this.qrError.set(false);
    try {
      // Loaded on demand: the QR library is only needed here (and in the install guide).
      const QRCode = (await import('qrcode')).default;
      this.qr.set(await QRCode.toDataURL(this.appLink, { margin: 1, width: 440, color: { dark: '#0C0F14', light: '#FFFFFF' } }));
    } catch {
      this.qrError.set(true);
    }
  }

  closeQr(): void {
    this.qrDialog()?.nativeElement.close();
  }

  /** Closed with Escape, the X, "Cerrar" or a tap outside: the focus goes back to the QR button. */
  onQrClosed(): void {
    this.qrOpen.set(false);
    const opener = this.qrOpener;
    setTimeout(() => opener?.focus());
  }

  readonly supported = this.passkeyService.isSupported();
  readonly biometric = this.passkeyService.biometricLabel();
  readonly passkeys = signal<Passkey[]>([]);
  readonly availability = signal<PushAvailability>('unsupported');
  readonly subscribed = signal(false);
  readonly devices = signal(0);
  readonly busy = signal(false);
  /** "Añadir passkey" pressed: asking for the password. */
  readonly asking = signal(false);
  readonly password = signal('');
  readonly passwordError = signal<string | null>(null);
  readonly username = computed(() => this.auth.user()?.username ?? '');

  readonly icon = passkeyIcon;

  ngOnInit(): void {
    const parts = this.parts();
    if (parts.includes('passkeys')) this.loadPasskeys();
    if (parts.includes('push')) this.refreshPush();
  }

  sameYear(iso: string): boolean {
    return new Date(iso).getFullYear() === new Date().getFullYear();
  }

  /** "hoy, 8:41", "ayer, 19:02", "hace 3 días", "2 mar". */
  used(iso: string): string {
    const d = new Date(iso);
    const now = new Date();
    const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((startOf(now) - startOf(d)) / DAY);
    const time = d.toLocaleTimeString('es-ES', { hour: 'numeric', minute: '2-digit' });
    if (days <= 0) return `hoy, ${time}`;
    if (days === 1) return `ayer, ${time}`;
    if (days < 7) return `hace ${days} días`;
    const opts: Intl.DateTimeFormatOptions = d.getFullYear() === now.getFullYear()
      ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
    return 'el ' + d.toLocaleDateString('es-ES', opts).replace('.', '');
  }

  private loadPasskeys(): void {
    if (!this.supported) return;
    this.passkeyService.list().subscribe({
      next: (l) => {
        this.passkeys.set(l);
        this.passkeysChange.emit(l.length);
      },
      error: () => undefined,
    });
  }

  private async refreshPush(): Promise<void> {
    this.availability.set(this.push.availability());
    try {
      const status = await this.push.status();
      this.subscribed.set(status.subscribed && this.push.permission() === 'granted');
      this.devices.set(status.devices);
    } catch {
      /* ignore */
    }
  }

  startPasskey(): void {
    this.asking.set(true);
    this.password.set('');
    this.passwordError.set(null);
    setTimeout(() => document.getElementById('pk-password')?.focus());
  }

  cancelPasskey(): void {
    this.asking.set(false);
    this.password.set('');
    this.passwordError.set(null);
  }

  async addPasskey(): Promise<void> {
    if (this.busy()) return;
    if (!this.password()) {
      this.passwordError.set('Escribe tu contraseña.');
      return;
    }
    this.busy.set(true);
    try {
      await this.passkeyService.register(this.password());
      this.cancelPasskey();
      this.notify.success(`Passkey creada. Ya puedes entrar con ${this.biometric}.`);
      this.loadPasskeys();
    } catch (err) {
      if (err instanceof PasskeyPasswordError) this.passwordError.set(err.message);
      else if (!isPasskeyCancel(err)) this.notify.error(err, 'No se pudo crear la passkey.');
    } finally {
      this.busy.set(false);
    }
  }

  async remove(p: Passkey): Promise<void> {
    if (!await this.confirmer.ask(`¿Eliminar la passkey «${p.name}»? Ya no podrás entrar con ella.`)) return;
    try {
      await firstValueFrom(this.passkeyService.delete(p.id));
      this.passkeys.update((l) => l.filter((x) => x.id !== p.id));
      this.passkeysChange.emit(this.passkeys().length);
      this.notify.success('Passkey eliminada');
    } catch (err) {
      this.notify.error(err, 'No se pudo eliminar la passkey.');
    }
  }

  async togglePush(): Promise<void> {
    this.busy.set(true);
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
      this.busy.set(false);
      await this.refreshPush();
    }
  }

  async test(): Promise<void> {
    this.busy.set(true);
    try {
      const { delivered } = await this.push.sendTest();
      if (delivered > 0) this.notify.success('Notificación de prueba enviada');
      else this.notify.error('No se pudo entregar la notificación. Vuelve a activarlas.');
    } catch (err) {
      this.notify.error(err, 'No se pudo enviar la prueba.');
    } finally {
      this.busy.set(false);
    }
  }
}
