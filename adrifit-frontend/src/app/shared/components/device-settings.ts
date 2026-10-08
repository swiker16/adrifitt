import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/services/notify.service';
import { isPasskeyCancel, Passkey, PasskeyPasswordError, PasskeyService } from '../../core/services/passkey.service';
import { PushAvailability, PushService } from '../../core/services/push.service';
import { ThemeToggle } from './theme-toggle';
import { InstallButton } from './install-button';
import { InstallService } from '../../core/services/install.service';

/** "Acceso y notificaciones": manage passkeys and push notifications on this device. */
@Component({
  selector: 'app-device-settings',
  imports: [MatIconModule, DatePipe, ThemeToggle, InstallButton],
  template: `
    <section class="block">
      <header class="block-head">
        <div class="ico"><mat-icon>contrast</mat-icon></div>
        <div>
          <h3>Apariencia</h3>
          <p>Modo claro, oscuro o automático (como tu dispositivo).</p>
        </div>
      </header>
      <app-theme-toggle />
    </section>

    <section class="block">
      <header class="block-head">
        <div class="ico"><mat-icon>install_mobile</mat-icon></div>
        <div>
          <h3>La app</h3>
          <p>AdriFitt en tu pantalla de inicio, como una app más.</p>
        </div>
      </header>
      @if (installer.installed()) {
        <p class="ok-line"><mat-icon>check_circle</mat-icon> Estás usando la app instalada.</p>
      } @else {
        <app-install-button variant="primary" [label]="installer.isMobile ? 'Descargar la app' : 'Descargar en el móvil'" />
      }
      @if (shareLink()) {
        <div class="share">
          <span class="share-label">Enlace de descarga para tus clientes</span>
          <div class="share-row">
            <code>{{ appLink }}</code>
            <button type="button" class="btn btn-light btn-sm" (click)="copyLink()" aria-label="Copiar enlace"><mat-icon>content_copy</mat-icon></button>
            @if (canShare) {
              <button type="button" class="btn btn-light btn-sm" (click)="shareApp()" aria-label="Compartir enlace"><mat-icon>share</mat-icon></button>
            }
          </div>
        </div>
      }
    </section>

    <section class="block">
      <header class="block-head">
        <div class="ico"><mat-icon>fingerprint</mat-icon></div>
        <div>
          <h3>Passkeys</h3>
          <p>Entra con {{ biometric }} en lugar de tu contraseña.</p>
        </div>
      </header>

      @if (!supported) {
        <p class="muted">Este navegador no admite passkeys.</p>
      } @else {
        @if (passkeys().length === 0) {
          <p class="muted">Aún no tienes ninguna passkey.</p>
        } @else {
          <ul class="list">
            @for (p of passkeys(); track p.id) {
              <li>
                <mat-icon class="kind">{{ p.synced ? 'cloud_done' : 'smartphone' }}</mat-icon>
                <div class="meta">
                  <strong>{{ p.name }}</strong>
                  <span>
                    Creada {{ p.createdAt | date: 'd MMM y' }}
                    · {{ p.lastUsedAt ? 'último uso ' + (p.lastUsedAt | date: 'd MMM, HH:mm') : 'sin usar todavía' }}
                    @if (p.synced) { · sincronizada }
                  </span>
                </div>
                <button type="button" class="btn btn-light btn-sm" (click)="remove(p)" [attr.aria-label]="'Eliminar ' + p.name">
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
                     [value]="password()" (input)="password.set(pkPassword.value); passwordError.set(null)" />
              @if (passwordError()) {
                <span class="err">{{ passwordError() }}</span>
              } @else {
                <span class="hint">Confirma que eres tú antes de crear la passkey.</span>
              }
            </div>
            <div class="confirm-actions">
              <button type="submit" class="btn btn-primary" [disabled]="busy()">
                <mat-icon>fingerprint</mat-icon> {{ busy() ? 'Un momento…' : 'Crear passkey' }}
              </button>
              <button type="button" class="btn btn-light" (click)="cancelPasskey()" [disabled]="busy()">Cancelar</button>
            </div>
          </form>
        } @else {
          <button type="button" class="btn btn-primary" (click)="startPasskey()" [disabled]="busy()">
            <mat-icon>add</mat-icon> Añadir passkey en este dispositivo
          </button>
        }
      }
    </section>

    <section class="block">
      <header class="block-head">
        <div class="ico"><mat-icon>notifications_active</mat-icon></div>
        <div>
          <h3>Notificaciones</h3>
          <p>Mensajes, recordatorios de revisión y pagos, al instante.</p>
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
            <div>
              <strong>{{ subscribed() ? 'Activadas en este dispositivo' : 'Desactivadas en este dispositivo' }}</strong>
              @if (devices() > 0) { <span class="muted small">{{ devices() }} dispositivo{{ devices() === 1 ? '' : 's' }} con avisos</span> }
            </div>
            <button type="button" class="switch" role="switch" [attr.aria-checked]="subscribed()" [class.on]="subscribed()"
                    (click)="togglePush()" [disabled]="busy()" aria-label="Notificaciones en este dispositivo">
              <span></span>
            </button>
          </div>
          @if (subscribed()) {
            <button type="button" class="btn btn-outline btn-sm" (click)="test()" [disabled]="busy()">
              <mat-icon>send</mat-icon> Enviar notificación de prueba
            </button>
          }
        }
      }
    </section>
  `,
  styles: `
    :host { display: grid; gap: 16px; }
    .block { min-width: 0; padding: 20px; display: grid; gap: 14px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-sm); }
    .block-head { display: flex; gap: 14px; align-items: center; }
    .block-head h3 { margin: 0; font-size: 1.05rem; }
    .block-head p { margin: 2px 0 0; color: var(--text-muted); font-size: 0.9rem; }
    .ico { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; background: var(--brand-50); color: var(--brand); flex-shrink: 0; }
    .muted { color: var(--text-muted); margin: 0; font-size: 0.92rem; line-height: 1.5; }
    .small { display: block; font-size: 0.82rem; }
    .inline { font-size: 17px; width: 17px; height: 17px; vertical-align: -3px; }
    .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .list li { display: flex; gap: 12px; align-items: center; padding: 10px 12px; border: 1px solid var(--border); border-radius: 12px; }
    .kind { color: var(--text-subtle); }
    .meta { flex: 1; min-width: 0; display: grid; }
    .meta strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta span { color: var(--text-subtle); font-size: 0.8rem; }
    .block > .btn { justify-self: start; max-width: 100%; white-space: normal; text-align: left; }
    .confirm { display: grid; gap: 12px; padding-top: 4px; }
    .confirm .field { max-width: 360px; }
    .confirm-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .toggle-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .ok-line { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--success-fg); font-weight: 600; font-size: .92rem; }
    .ok-line mat-icon { color: var(--success); }
    .share { display: grid; gap: 6px; padding-top: 12px; border-top: 1px solid var(--border); }
    .share-label { font-size: .8rem; font-weight: 600; color: var(--text-muted); }
    .share-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .share-row code {
      flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .82rem;
      padding: 8px 10px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border); color: var(--brand-fg);
    }
    .switch { width: 50px; height: 30px; border-radius: 99px; border: 0; background: var(--ink-200); position: relative; cursor: pointer; transition: background .2s; flex-shrink: 0; }
    .switch span { position: absolute; top: 3px; left: 3px; width: 24px; height: 24px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .2s; }
    .switch.on { background: var(--success); }
    .switch.on span { transform: translateX(20px); }
    .switch:disabled { opacity: .6; cursor: default; }
  `,
})
export class DeviceSettings implements OnInit {
  private readonly passkeyService = inject(PasskeyService);
  private readonly auth = inject(AuthService);
  private readonly push = inject(PushService);
  private readonly notify = inject(NotifyService);
  readonly installer = inject(InstallService);

  /** Trainer: show the download link to share with clients. */
  readonly shareLink = input(false);
  readonly appLink = this.installer.appLink();
  readonly canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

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

  ngOnInit(): void {
    this.loadPasskeys();
    this.refreshPush();
  }

  private loadPasskeys(): void {
    if (!this.supported) return;
    this.passkeyService.list().subscribe({ next: (l) => this.passkeys.set(l), error: () => undefined });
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
    if (!confirm(`¿Eliminar la passkey «${p.name}»? Ya no podrás entrar con ella.`)) return;
    try {
      await firstValueFrom(this.passkeyService.delete(p.id));
      this.passkeys.update((l) => l.filter((x) => x.id !== p.id));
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
