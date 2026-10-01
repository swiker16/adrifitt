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
    <section class="block" [class.highlight]="temporary()">
      <header class="block-head">
        <div class="ico"><mat-icon>lock</mat-icon></div>
        <div>
          <h3>Contraseña</h3>
          <p>{{ temporary() ? 'Estás usando una contraseña temporal: elige la tuya.' : 'Cámbiala cuando quieras. Al menos 8 caracteres.' }}</p>
        </div>
      </header>
      <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
        <input type="text" name="username" autocomplete="username" [value]="username()" hidden readonly />
        <div class="field">
          <label for="pw-current">{{ temporary() ? 'Contraseña temporal' : 'Contraseña actual' }}</label>
          <input id="pw-current" [type]="show() ? 'text' : 'password'" formControlName="currentPassword" autocomplete="current-password" />
          @if (form.controls.currentPassword.touched && form.controls.currentPassword.invalid) {
            <span class="err">Escribe tu contraseña actual.</span>
          }
        </div>
        <div class="field">
          <label for="pw-new">Nueva contraseña</label>
          <input id="pw-new" [type]="show() ? 'text' : 'password'" formControlName="newPassword" autocomplete="new-password" />
          @if (form.controls.newPassword.touched && form.controls.newPassword.invalid) {
            <span class="err">Mínimo 8 caracteres.</span>
          }
        </div>
        <div class="field">
          <label for="pw-repeat">Repite la nueva contraseña</label>
          <input id="pw-repeat" [type]="show() ? 'text' : 'password'" formControlName="repeatPassword" autocomplete="new-password" />
          @if (form.controls.repeatPassword.touched && form.hasError('mismatch')) {
            <span class="err">Las contraseñas no coinciden.</span>
          }
        </div>
        <label class="show-pw">
          <input type="checkbox" [checked]="show()" (change)="show.set(!show())" /> Mostrar contraseñas
        </label>
        @if (error()) {
          <div class="alert error"><mat-icon>error</mat-icon><span>{{ error() }}</span></div>
        }
        <button type="submit" class="btn btn-primary" [disabled]="saving()">
          <mat-icon>{{ saving() ? 'hourglass_empty' : 'lock_reset' }}</mat-icon>
          {{ saving() ? 'Guardando…' : 'Cambiar contraseña' }}
        </button>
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
    @media (max-width: 640px) { .btn { justify-self: stretch; } }
  `,
})
export class PasswordCard {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotifyService);

  /** The user still has the temporary password the trainer gave them. */
  readonly temporary = input(false);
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
