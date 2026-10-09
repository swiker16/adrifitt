import { Component, computed, inject, input, output, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { AuthService } from '../../core/auth/auth.service';
import { NotifyService } from '../../core/services/notify.service';
import { apiErrorMessage } from '../utils/download';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const next = group.get('newPassword')?.value;
  const repeat = group.get('repeatPassword')?.value;
  return next && repeat && next !== repeat ? { mismatch: true } : null;
}

/** "Contraseña" card of the settings screens (trainer and client). */
@Component({
  selector: 'app-password-card',
  imports: [ReactiveFormsModule, MatIconModule],
  template: `
    <section class="block" [class.highlight]="temporary()" [class.compact]="compact()">
      <header class="block-head">
        <div class="ico"><mat-icon>{{ compact() ? 'password' : 'lock' }}</mat-icon></div>
        <div>
          <h3>Contraseña</h3>
          <p>{{ temporary() ? 'Estás usando una contraseña temporal: elige la tuya.' : 'Cámbiala cuando quieras. Al menos 8 caracteres.' }}</p>
        </div>
      </header>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <input type="text" name="username" autocomplete="username" [value]="username()" hidden readonly />
        <div class="field">
          <label for="pw-current">{{ temporary() ? 'Contraseña temporal' : 'Contraseña actual' }}</label>
          <input id="pw-current" [type]="show() ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password"
                 [attr.aria-invalid]="form.controls.currentPassword.touched && form.controls.currentPassword.invalid"
                 aria-describedby="pw-current-err" />
          @if (form.controls.currentPassword.touched && form.controls.currentPassword.invalid) {
            <span class="err" id="pw-current-err">Escribe tu contraseña actual.</span>
          }
        </div>
        <div class="pair">
          <div class="field">
            <label for="pw-new">{{ compact() ? 'Nueva' : 'Nueva contraseña' }}</label>
            <input id="pw-new" [type]="show() ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password"
                   [attr.aria-invalid]="form.controls.newPassword.touched && form.controls.newPassword.invalid"
                   aria-describedby="pw-new-err" />
            @if (form.controls.newPassword.touched && form.controls.newPassword.invalid) {
              <span class="err" id="pw-new-err">Mínimo 8 caracteres.</span>
            }
          </div>
          <div class="field">
            <label for="pw-repeat">{{ compact() ? 'Repite la nueva' : 'Repite la nueva contraseña' }}</label>
            <input id="pw-repeat" [type]="show() ? 'text' : 'password'" formControlName="repeatPassword" autocomplete="new-password"
                   [attr.placeholder]="compact() ? 'Repite…' : null"
                   [attr.aria-invalid]="form.controls.repeatPassword.touched && form.hasError('mismatch')"
                   aria-describedby="pw-repeat-err" />
            @if (form.controls.repeatPassword.touched && form.hasError('mismatch')) {
              <span class="err" id="pw-repeat-err">Las contraseñas no coinciden.</span>
            }
          </div>
        </div>
        @if (error()) {
          <div class="alert error" role="alert"><mat-icon>error</mat-icon><span>{{ error() }}</span></div>
        }
        @if (compact()) {
          <div class="actions">
            <button type="button" class="show-btn" (click)="show.set(!show())" [attr.aria-pressed]="show()">
              <mat-icon>{{ show() ? 'visibility_off' : 'visibility' }}</mat-icon> {{ show() ? 'Ocultar contraseñas' : 'Mostrar contraseñas' }}
            </button>
            <button type="submit" class="btn btn-outline btn-sm submit" [disabled]="saving()">
              @if (saving()) { <mat-icon>hourglass_empty</mat-icon> Guardando… } @else { Cambiar contraseña }
            </button>
          </div>
        } @else {
          <label class="show-pw">
            <input type="checkbox" [checked]="show()" (change)="show.set(!show())" /> Mostrar contraseñas
          </label>
          <button type="submit" class="btn btn-primary" [disabled]="saving()">
            <mat-icon>{{ saving() ? 'hourglass_empty' : 'lock_reset' }}</mat-icon>
            {{ saving() ? 'Guardando…' : 'Cambiar contraseña' }}
          </button>
        }
      </form>
    </section>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .block { padding: 20px; display: grid; gap: 16px; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-sm); }
    .block.highlight { border-color: var(--brand); box-shadow: 0 0 0 4px rgba(255, 107, 26, 0.12), var(--shadow-sm); }
    .block-head { display: flex; gap: 14px; align-items: center; }
    .block-head h3 { margin: 0; font-size: 1.05rem; }
    .block-head p { margin: 2px 0 0; color: var(--text-muted); font-size: 0.9rem; }
    .ico { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; background: var(--brand-50); color: var(--brand); flex-shrink: 0; }
    form { display: grid; gap: 14px; }
    .show-pw { display: flex; align-items: center; gap: 10px; font-size: 0.87rem; color: var(--text-muted); cursor: pointer; }
    .show-pw input { width: 18px; height: 18px; accent-color: var(--brand); }
    .btn { justify-self: start; }
    .alert { margin: 0; }
    @media (max-width: 640px) { .block:not(.compact) .btn { justify-self: stretch; } }
    .pair { display: grid; gap: 14px; }

    /* Compact (trainer settings): the look of the 3-column settings cards. */
    .block.compact { padding: 14px 16px; gap: 10px; }
    .compact .block-head { gap: 10px; align-items: flex-start; }
    .compact .block-head h3 { font-size: 14.5px; }
    .compact .block-head p { font-size: 12px; line-height: 1.35; margin-top: 1px; }
    .compact .ico { width: 34px; height: 34px; border-radius: 11px; }
    .compact .ico mat-icon { font-size: 19px; width: 19px; height: 19px; }
    .compact form { gap: 10px; }
    .compact .field { gap: 4px; }
    .compact .field label { font-size: 11.5px; color: var(--text-muted); }
    .compact .field input { min-height: 40px; padding: 8px 11px; border-radius: 11px; font-size: 13px; box-shadow: none; border-color: var(--border); }
    .compact .pair { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; }
    .compact .actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .show-btn {
      display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0; border: 0; background: none;
      font: inherit; font-size: 12px; color: var(--text-muted); cursor: pointer; min-width: 0; text-align: left;
    }
    .compact .submit { flex-shrink: 0; }
    .show-btn:hover { color: var(--text); }
    .show-btn mat-icon { font-size: 16px; width: 16px; height: 16px; }
    .compact .submit { min-height: 34px; padding: 0 12px; border-radius: 10px; font-size: 12.5px; }
    @media (max-width: 640px) {
      .compact .field input { min-height: 44px; font-size: 16px; }
      .show-btn { min-height: 44px; }
      .compact .submit { min-height: 44px; }
    }
    @media (max-width: 380px) { .compact .pair { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class PasswordCard {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotifyService);

  /** The user still has the temporary password the trainer gave them. */
  readonly temporary = input(false);
  /** Trainer settings: smaller card, "Nueva" and "Repite la nueva" side by side. */
  readonly compact = input(false);
  readonly changed = output<void>();

  readonly username = computed(() => this.auth.user()?.username ?? '');
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly show = signal(false);

  readonly form = this.fb.nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(100)]],
      repeatPassword: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    if (this.saving()) return;
    const v = this.form.getRawValue();
    if (v.newPassword === v.currentPassword) {
      this.error.set('La nueva contraseña debe ser distinta de la actual.');
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.auth.changePassword({ currentPassword: v.currentPassword, newPassword: v.newPassword }).subscribe({
      next: () => {
        this.saving.set(false);
        this.form.reset();
        this.notify.success('Contraseña cambiada');
        this.changed.emit();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(apiErrorMessage(err, err?.status === 400 || err?.status === 401
          ? 'La contraseña actual no es correcta.' : 'No se pudo cambiar la contraseña.'));
      },
    });
  }
}
