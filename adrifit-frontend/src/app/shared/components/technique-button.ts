import { Component, computed, inject, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TechniqueVideosService } from '../../core/services/technique-videos.service';
import { DemoVideoRef } from '../models/workout.model';

/**
 * «Ver técnica» of an exercise: opens every video of it (the trainer's demonstration, what the trainer sent
 * and the client's own with the correction) in the full-screen viewer. Shows how many there are and a dot
 * when something is new; renders nothing when the exercise has no video yet.
 */
@Component({
  selector: 'app-technique-button',
  imports: [MatIconModule],
  template: `
    @if (count() > 0) {
      <button type="button" class="tq" [class.dark]="variant() === 'dark'" (click)="open($event)"
        [attr.aria-label]="'Ver la técnica de ' + exercise() + ': ' + count() + (count() === 1 ? ' vídeo' : ' vídeos') + (unseen() ? ', hay algo nuevo' : '')">
        <mat-icon aria-hidden="true">play_circle</mat-icon>
        @if (variant() !== 'dark') { <span>{{ text() }}</span> }
        @if (count() > 1) { <b class="n" aria-hidden="true">{{ count() }}</b> }
        @if (unseen()) { <i class="dot" aria-hidden="true"></i> }
      </button>
    }
  `,
  styles: `
    :host { display: contents; }
    .tq {
      position: relative; display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 12px 0 8px; border-radius: 999px;
      border: 1px solid var(--brand-200, var(--brand)); background: var(--brand-50); color: var(--brand-fg, var(--brand-600));
      font: inherit; font-size: 0.82rem; font-weight: 700; cursor: pointer; white-space: nowrap; flex: none;
      transition: background .15s, transform .15s;
    }
    .tq:hover { background: color-mix(in srgb, var(--brand) 16%, var(--surface)); }
    .tq:active { transform: scale(.97); }
    .tq:focus-visible { outline: none; box-shadow: var(--ring); }
    .tq mat-icon { font-size: 20px; width: 20px; height: 20px; color: var(--brand); }
    .n {
      min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px; display: grid; place-items: center;
      background: var(--brand); color: #fff; font-size: .7rem;
    }
    .dot { position: absolute; top: -2px; right: -2px; width: 10px; height: 10px; border-radius: 50%; background: var(--success, #22c55e); border: 2px solid var(--surface); }
    .tq.dark {
      height: 36px; min-height: 0; padding: 0 8px; gap: 4px; border: none; border-radius: 12px; font-size: .78rem; font-weight: 600;
      background: color-mix(in srgb, var(--on-dark-1) 10%, transparent); color: var(--on-dark-1);
    }
    .tq.dark mat-icon { color: var(--brand-400, var(--brand)); }
    .tq.dark .dot { border-color: var(--ink-900); }
  `,
})
export class TechniqueButton {
  private readonly service = inject(TechniqueVideosService);

  readonly exercise = input.required<string>();
  readonly demo = input<DemoVideoRef | null | undefined>(null);
  /** Exercises offered by «Grábate» inside the viewer. */
  readonly exercises = input<string[]>([]);
  readonly text = input('Ver técnica');
  /** dark: on the rest card. */
  readonly variant = input<'light' | 'dark'>('light');

  private readonly clips = computed(() => this.service.clips(this.exercise(), this.demo()));
  readonly count = computed(() => this.clips().length);
  readonly unseen = computed(() => this.clips().some((c) => c.unseen));

  constructor() {
    this.service.refresh();
  }

  open(event: Event): void {
    event.stopPropagation();
    const list = this.exercises();
    this.service.open({ exercise: this.exercise(), demo: this.demo() ?? null, exercises: list.length ? list : [this.exercise()] });
  }
}
