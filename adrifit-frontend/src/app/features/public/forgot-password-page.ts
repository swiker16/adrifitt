import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { apiErrorMessage } from '../../shared/utils/download';
import { PublicFrame } from './public-frame';

/** "¿Has olvidado tu contraseña?": asks for the e-mail or username and sends the link. */
@Component({
  selector: 'app-forgot-password-page',
  imports: [FormsModule, RouterLink, MatIconModule, PublicFrame],
  template: `
    <app-public-frame>
      @if (sent()) {
        <div class="card"><div class="state">
          <div class="big-icon"><mat-icon>mark_email_read</mat-icon></div>
          <h2>Revisa tu correo</h2>
          <p>Si hay una cuenta con esos datos, te hemos enviado un email con un enlace para elegir una contraseña nueva.
            El enlace caduca en 1 hora. Mira también en la carpeta de spam.</p>
          <a routerLink="/login" class="btn btn-primary">Volver a iniciar sesión</a>
        </div></div>
      } @else {
        <div class="page-head">
          <h1>¿Has olvidado tu <span class="accent">contraseña</span>?</h1>
          <p>Escribe tu email o tu usuario y te enviaremos un enlace para elegir una nueva.</p>
        </div>
        <form class="card" (ngSubmit)="send()" novalidate>
          <div class="field">
            <label for="fp-id">Email o usuario</label>
            <input id="fp-id" name="emailOrUsername" [(ngModel)]="emailOrUsername" autocomplete="username"
                   autocapitalize="none" spellcheck="false" enterkeyhint="send" />
          </div>
          @if (error()) { <div class="alert error"><mat-icon>error</mat-icon><span>{{ error() }}</span></div> }
          <button type="submit" class="btn btn-primary btn-lg btn-block" [disabled]="sending()">
            @if (sending()) { Enviando… } @else { Enviarme el enlace <mat-icon>send</mat-icon> }
          </button>
          <a routerLink="/login" class="back-link"><mat-icon>arrow_back</mat-icon> Volver a iniciar sesión</a>
        </form>
      }
    </app-public-frame>
  `,
  styleUrl: './activate-page.scss',
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);

  emailOrUsername = '';
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly error = signal<string | null>(null);

  send(): void {
    if (!this.emailOrUsername.trim()) {
      this.error.set('Escribe tu email o tu usuario.');
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    this.auth.requestPasswordReset(this.emailOrUsername.trim()).subscribe({
      next: () => {
        this.sending.set(false);
        this.sent.set(true);
      },
      error: (err) => {
        this.sending.set(false);
        this.error.set(apiErrorMessage(err, 'No se pudo enviar el enlace.'));
      },
    });
  }
}
