import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { QuestionnaireView as QView, QvItem } from '../models/lead.model';
import { SecureImg } from './secure-img';
import { BILLING_PERIOD_LABEL } from '../models/plan.model';

/**
 * Read-only view of an answered initial questionnaire (lead review and client file). The server
 * sends it already organised by the questionnaire's sections, whichever template it was.
 */
@Component({
  selector: 'app-questionnaire-view',
  imports: [MatIconModule, SecureImg],
  template: `
    @if (q(); as q) {
      <div class="q-head">
        <strong>{{ q.title }}</strong>
        @if (q.planName) { <span class="badge orange">Plan {{ q.planName }}@if (q.billingPeriod) { · {{ periodLabel[q.billingPeriod].toLowerCase() }} }</span> }
      </div>

      @if (showHealth() && healthItems().length) {
        <div class="alert error health">
          <mat-icon>warning</mat-icon>
          <div>
            <strong>Atención a la salud</strong>
            @for (h of healthItems(); track h.label) { <p><b>{{ h.label }}:</b> {{ h.value }}</p> }
          </div>
        </div>
      }

      <div class="sections">
        <section>
          <h4><mat-icon>person</mat-icon> Datos personales</h4>
          <dl>@for (i of q.personal; track i.label) { <dt>{{ i.label }}</dt><dd>{{ i.value }}</dd> }</dl>
        </section>
        @if (q.measurements.length) {
          <section>
            <h4><mat-icon>straighten</mat-icon> Medidas iniciales</h4>
            <dl>@for (i of q.measurements; track i.label) { <dt>{{ i.label }}</dt><dd>{{ i.value }}</dd> }</dl>
          </section>
        }
        @for (s of q.sections; track s.title) {
          <section>
            <h4><mat-icon>assignment</mat-icon> {{ s.title }}</h4>
            <dl class="qa">
              @for (i of s.items; track i.label) {
                <dt>{{ i.label }}</dt><dd [class.flag]="i.health">{{ i.value }}</dd>
              }
            </dl>
          </section>
        }
      </div>

      @if (showPhotos() && q.photos.length) {
        <section class="photos-sec">
          <h4><mat-icon>photo_camera</mat-icon> Fotos del cuestionario</h4>
          <div class="photos">
            @for (p of q.photos; track p.id) {
              <app-secure-img [src]="p.url" alt="Foto del cuestionario" imgClass="qv-photo" />
            }
          </div>
        </section>
      }
    }
  `,
  styles: `
    :host { display: grid; gap: 14px; }
    .q-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: .95rem; }
    .health { align-items: flex-start; }
    .health p { margin: 4px 0 0; white-space: pre-line; }
    .sections { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
    section { border: 1px solid var(--border); border-radius: 14px; padding: 14px 16px; background: var(--surface-2); min-width: 0; }
    h4 { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; font-size: .92rem; }
    h4 mat-icon { font-size: 18px; width: 18px; height: 18px; color: var(--brand); }
    dl { margin: 0; display: grid; grid-template-columns: minmax(96px, auto) 1fr; gap: 6px 12px; font-size: .88rem; }
    dl.qa { grid-template-columns: 1fr; gap: 2px; }
    dl.qa dt { margin-top: 8px; }
    dl.qa dt:first-child { margin-top: 0; }
    dt { color: var(--text-subtle); }
    dd { margin: 0; overflow-wrap: anywhere; white-space: pre-line; color: var(--text); }
    dd.flag { color: var(--danger-fg); font-weight: 600; }
    .photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; }
    :host ::ng-deep .qv-photo { width: 100%; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 10px; display: block; }
  `,
})
export class QuestionnaireView {
  readonly q = input<QView | null>(null);
  /** The health warning on top (off when the page already shows it). */
  readonly showHealth = input(true);
  /** The questionnaire photos at the end (off when the page already shows them). */
  readonly showPhotos = input(true);
  readonly periodLabel = BILLING_PERIOD_LABEL;

  /** Answers to health questions that are not "no / nada". */
  readonly healthItems = computed<QvItem[]>(() =>
    (this.q()?.sections ?? []).flatMap((s) => s.items).filter((i) => i.health));
}
