import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { BugReportService } from '../../core/services/bug-report.service';
import { NotifyService } from '../../core/services/notify.service';
import { apiErrorMessage } from '../utils/download';

const MAX_SCREENSHOT_MB = 8;

/** "Reportar un error" (opened through BugReportService). Lives in the trainer and client layouts. */
@Component({
  selector: 'app-bug-report-dialog',
  imports: [FormsModule, MatIconModule],
  template: `
    @if (reports.open(); as state) {
      <div class="modal-backdrop" (click)="close()">
        <form class="modal" role="dialog" aria-modal="true" aria-labelledby="bug-report-title"
              (click)="$event.stopPropagation()" (ngSubmit)="send()" (keydown.escape)="close()">
          <div class="modal-head">
            <h2 id="bug-report-title">Reportar un error</h2>
            <button type="button" class="modal-close" (click)="close()" aria-label="Cerrar" [disabled]="sending()">
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="modal-body">
            <p class="intro">
              {{ state.afterCrash ? 'Algo ha fallado en esta pantalla.' : '¿Algo no funciona como debería?' }}
              Cuéntanos qué estabas haciendo y qué ha pasado. Se envía con la pantalla en la que estás y el tipo de
              dispositivo para poder arreglarlo.
            </p>
            <div class="field">
              <label for="bug-desc">Qué ha pasado</label>
              <textarea id="bug-desc" name="description" rows="5" maxlength="4000" required [(ngModel)]="description"
                        [disabled]="sending()" placeholder="Ej.: al pulsar «Guardar» en el registro del entreno no se guarda la serie."
                        data-testid="bug-description"></textarea>
            </div>

            <div class="shot">
              @if (screenshot(); as file) {
                <span class="file"><mat-icon>image</mat-icon> {{ file.name }}</span>
                <button type="button" class="btn btn-light btn-sm" (click)="screenshot.set(null)" [disabled]="sending()">Quitar</button>
              } @else {
                <label class="btn btn-outline btn-sm">
                  <input type="file" accept="image/png,image/jpeg,image/webp" (change)="onFile($event)" [disabled]="sending()" />
                  <mat-icon>add_photo_alternate</mat-icon> Adjuntar captura (opcional)
                </label>
              }
            </div>
            @if (fileError()) { <p class="err">{{ fileError() }}</p> }
          </div>

          <div class="modal-foot">
            <button type="button" class="btn btn-outline" (click)="close()" [disabled]="sending()">Cancelar</button>
            <button type="submit" class="btn btn-primary" [disabled]="sending() || description.trim().length < 5">
              <mat-icon>send</mat-icon> {{ sending() ? 'Enviando…' : 'Enviar' }}
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: `
    .intro { margin: 0 0 14px; color: var(--text-muted); line-height: 1.5; font-size: 0.92rem; }
    .shot { display: flex; align-items: center; gap: 10px; margin-top: 14px; flex-wrap: wrap; }
    .shot label { position: relative; cursor: pointer; }
    .shot input { position: absolute; inset: 0; opacity: 0; width: 100%; cursor: pointer; }
    .file { display: inline-flex; align-items: center; gap: 6px; font-size: 0.88rem; min-width: 0; overflow-wrap: anywhere; }
    .file mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--text-muted); }
    .err { margin: 8px 0 0; }
  `,
})
export class BugReportDialog {
  readonly reports = inject(BugReportService);
  private readonly notify = inject(NotifyService);

  description = '';
  readonly screenshot = signal<File | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly sending = signal(false);

  onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.fileError.set(null);
    if (!file) return;
    if (file.size > MAX_SCREENSHOT_MB * 1024 * 1024) {
      this.fileError.set(`La captura no puede superar los ${MAX_SCREENSHOT_MB} MB.`);
      return;
    }
    this.screenshot.set(file);
  }

  send(): void {
    const text = this.description.trim();
    if (text.length < 5 || this.sending()) return;
    this.sending.set(true);
    this.reports.send(text, this.screenshot()).subscribe({
      next: () => {
        this.sending.set(false);
        this.reset();
        this.reports.close();
        this.notify.success('¡Gracias! Hemos recibido el reporte y lo revisaremos.');
      },
      error: (err) => {
        this.sending.set(false);
        this.notify.error(apiErrorMessage(err, 'No se pudo enviar el reporte. Inténtalo de nuevo.'));
      },
    });
  }

  close(): void {
    if (this.sending()) return;
    this.reports.close();
  }

  private reset(): void {
    this.description = '';
    this.screenshot.set(null);
    this.fileError.set(null);
  }
}
