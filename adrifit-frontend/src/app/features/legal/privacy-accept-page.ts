import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { PrivacyService, PrivacyStatus } from '../../core/services/privacy.service';
import { apiErrorMessage } from '../../shared/utils/download';
import { PublicFrame } from '../public/public-frame';

/**
 * GDPR: before using the app (and whenever the policy changes) the client accepts the privacy policy and gives
 * explicit consent for his health data (art. 7 and 9.2.a). Both are recorded with the date and the version.
 */
@Component({
  selector: 'app-privacy-accept-page',
  imports: [FormsModule, RouterLink, MatIconModule, PublicFrame],
  template: `
    <app-public-frame>
      <div class="card">
        <div class="page-head">
          <span class="badge-icon" aria-hidden="true"><mat-icon>verified_user</mat-icon></span>
          <h1>{{ updated() ? 'Hemos actualizado nuestra política' : 'Tu privacidad' }}</h1>
          <p>{{ updated()
            ? 'Léela y vuelve a aceptarla para seguir usando AdriFitt.'
            : 'Antes de empezar, queremos que sepas qué hacemos con tus datos.' }}</p>
        </div>

        <ul class="points">
          <li><mat-icon aria-hidden="true">lock</mat-icon><span>Solo tu entrenador ve tus datos, fotos y analíticas. Nunca otros clientes.</span></li>
          <li><mat-icon aria-hidden="true">block</mat-icon><span>No vendemos tus datos ni te enviamos publicidad.</span></li>
          <li><mat-icon aria-hidden="true">download</mat-icon><span>Puedes descargar todos tus datos o pedir que se borren desde Ajustes.</span></li>
        </ul>

        <form (ngSubmit)="submit()" class="form">
          <label class="check">
            <input type="checkbox" name="privacy" [(ngModel)]="privacyOk" />
            <span>He leído y acepto la <a routerLink="/privacidad" target="_blank">política de privacidad<span class="sr-only"> (se abre en otra pestaña)</span></a>
              y el <a routerLink="/aviso-legal" target="_blank">aviso legal<span class="sr-only"> (se abre en otra pestaña)</span></a>.</span>
          </label>
          <label class="check">
            <input type="checkbox" name="health" [(ngModel)]="healthOk" />
            <span>Doy mi <strong>consentimiento expreso</strong> para que AdriFitt trate mis datos de salud (lesiones, condiciones médicas,
              medidas, fotos de progreso, analíticas y seguimientos) para preparar y ajustar mi plan. Puedo retirarlo cuando quiera.</span>
          </label>

          @if (error()) {
            <div class="alert error" role="alert"><mat-icon aria-hidden="true">error</mat-icon><span>{{ error() }}</span></div>
          }

          <button type="submit" class="btn btn-primary" [disabled]="!privacyOk || !healthOk || saving()">
            {{ saving() ? 'Guardando…' : 'Aceptar y continuar' }}
          </button>
          <button type="button" class="lnk" (click)="auth.logout()">Ahora no, cerrar sesión</button>
        </form>
      </div>
    </app-public-frame>
  `,
  styles: `
    @use '../public/public';
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .badge-icon { justify-self: center; width: 56px; height: 56px; border-radius: 18px; display: grid; place-items: center;
      background: var(--brand-gradient); color: #fff; box-shadow: var(--brand-glow); }
    .badge-icon mat-icon { font-size: 30px; width: 30px; height: 30px; }
    .points { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
    .points li { display: flex; gap: 10px; align-items: flex-start; font-size: 0.92rem; line-height: 1.5; }
    .points mat-icon { color: var(--brand); flex: none; font-size: 20px; width: 20px; height: 20px; margin-top: 1px; }
    .form { display: grid; gap: 14px; }
    .check { padding: 12px 14px; border: 1px solid var(--border); border-radius: 14px; color: var(--text); }
    .check:has(input:checked) { border-color: var(--brand); background: var(--brand-50); }
    .check a { color: var(--brand-fg); text-decoration: underline; text-underline-offset: 2px; }
    .btn { min-height: 48px; width: 100%; }
    .lnk { justify-self: center; min-height: 44px; border: 0; background: none; cursor: pointer; font: inherit; font-size: 0.9rem;
      color: var(--text-muted); text-decoration: underline; text-underline-offset: 2px; }
  `,
})
export class PrivacyAcceptPage {
  readonly auth = inject(AuthService);
  private readonly privacy = inject(PrivacyService);
  private readonly router = inject(Router);

  privacyOk = false;
  healthOk = false;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** He had accepted an older version. */
  readonly updated = signal(false);

  constructor() {
    this.privacy.status().subscribe({
      next: (s: PrivacyStatus) => {
        if (s.accepted) {
          this.router.navigateByUrl('/client/dashboard');
          return;
        }
        this.updated.set(!!s.acceptedVersion);
      },
      error: () => undefined,
    });
  }

  submit(): void {
    const user = this.auth.user();
    if (!user || !this.privacyOk || !this.healthOk) return;
    this.saving.set(true);
    this.error.set(null);
    this.privacy.accept(user.userId).subscribe({
      next: () => this.router.navigateByUrl('/client/dashboard'),
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, 'No se ha podido guardar. Inténtalo de nuevo.'));
      },
    });
  }
}
