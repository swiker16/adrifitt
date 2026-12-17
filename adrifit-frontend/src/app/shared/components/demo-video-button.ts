import { Component, ElementRef, booleanAttribute, input, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DemoVideoRef } from '../models/workout.model';
import { VideoPlayer } from './video-player';

/**
 * "Ver vídeo" of a routine exercise: opens the trainer's demonstration in a dialog inside the app. Renders
 * nothing when the exercise has no video. Nothing is downloaded until the button is pressed.
 */
@Component({
  selector: 'app-demo-video-button',
  imports: [MatIconModule, VideoPlayer],
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    @if (video(); as v) {
      <button #trigger type="button" class="dv" [class.compact]="compact()" (click)="open($event)"
              [attr.aria-label]="'Ver vídeo de cómo se hace ' + exercise()" title="Ver vídeo demostrativo">
        <mat-icon aria-hidden="true">play_circle</mat-icon>
        @if (!compact()) { <span>{{ text() }}</span> }
        @if (!compact() && v.durationSeconds) { <span class="len">{{ length(v.durationSeconds) }}</span> }
      </button>
      @if (opened()) {
        <div class="modal-backdrop" (click)="close()">
          <div class="modal dv-modal" role="dialog" aria-modal="true" [attr.aria-label]="'Vídeo: ' + exercise()" (click)="$event.stopPropagation()">
            <div class="modal-head">
              <h2>{{ exercise() }}</h2>
              <button type="button" class="icon-btn" (click)="close()" aria-label="Cerrar vídeo"><mat-icon>close</mat-icon></button>
            </div>
            <div class="modal-body">
              <app-video-player [videoId]="v.id" source="exercise" [autoplay]="true" [noDownload]="true"
                                [label]="exercise()" [duration]="v.durationSeconds" />
              <p class="hint"><mat-icon aria-hidden="true">sports</mat-icon> Vídeo de tu entrenador: fíjate en la técnica antes de empezar.</p>
            </div>
          </div>
        </div>
      }
    }
  `,
  styles: `
    :host { display: contents; }
    .dv {
      display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px 0 8px; border-radius: 999px;
      border: 1px solid var(--brand-200, var(--brand)); background: var(--brand-50); color: var(--brand-fg, var(--brand-600));
      font: inherit; font-size: 0.82rem; font-weight: 700; cursor: pointer; white-space: nowrap; flex: none;
      transition: background .15s, transform .15s;
    }
    .dv:hover { background: color-mix(in srgb, var(--brand) 16%, var(--surface)); }
    .dv:active { transform: scale(.97); }
    .dv:focus-visible { outline: none; box-shadow: var(--ring); }
    .dv mat-icon { font-size: 20px; width: 20px; height: 20px; color: var(--brand); }
    .dv .len { font-weight: 600; color: var(--text-muted); font-size: 0.76rem; }
    .dv.compact { width: 40px; height: 40px; padding: 0; justify-content: center; }
    .dv.compact mat-icon { font-size: 24px; width: 24px; height: 24px; }
    .dv-modal { max-width: 640px; }
    .modal-head h2 { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .modal-body { display: grid; gap: 10px; }
    .hint { margin: 0; display: flex; gap: 6px; align-items: center; font-size: .82rem; color: var(--text-muted); }
    .hint mat-icon { font-size: 17px; width: 17px; height: 17px; color: var(--brand); }
  `,
})
export class DemoVideoButton {
  readonly video = input<DemoVideoRef | null | undefined>(null);
  readonly exercise = input('');
  /** Button text (the client's screens say «Ver cómo se hace»). */
  readonly text = input('Ver vídeo');
  /** Just the play icon (tight rows). */
  readonly compact = input(false, { transform: booleanAttribute });

  readonly opened = signal(false);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');

  open(event: Event): void {
    event.stopPropagation();
    this.opened.set(true);
  }

  close(): void {
    if (!this.opened()) return;
    this.opened.set(false);
    this.trigger()?.nativeElement.focus();
  }

  length(seconds: number): string {
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
