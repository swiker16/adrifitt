import { Component, booleanAttribute, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { ExerciseBlock } from '../models/workout.model';
import { blockDetails, blockLabel, blockMeta, blockView } from '../utils/blocks';

/**
 * Blocks of a routine exercise (warm-up, rest-pause, normal series…), each with the colour of its type.
 * Full: one card per block (client "Mi rutina"). Compact: one line per block (trainer detail, workout log).
 */
@Component({
  selector: 'app-exercise-blocks',
  imports: [MatIconModule],
  template: `
    @if (compact()) {
      <ol class="clist" [attr.aria-label]="label()">
        @for (b of compactItems(); track $index; let i = $index) {
          <li class="crow" [class]="b.cls">
            <span class="num sm" aria-hidden="true">{{ i + 1 }}</span>
            <div class="ctext">
              <span class="clabel">{{ b.label }}</span>
              @if (b.details) { <span class="cdetails">{{ b.details }}</span> }
              @if (b.note) { <span class="cnote">{{ b.note }}</span> }
            </div>
          </li>
        }
      </ol>
    } @else {
      <ol class="cards" [attr.aria-label]="label()">
        @for (v of views(); track $index; let i = $index) {
          <li class="card" [class]="v.cls">
            <div class="head">
              <span class="num" aria-hidden="true">{{ i + 1 }}</span>
              <div class="titles">
                <div class="title">{{ v.label }}</div>
                <div class="sub">{{ v.subtitle }}</div>
              </div>
              @if (v.badge) { <span class="sbadge">{{ v.badge }}</span> }
            </div>
            @if (v.main.length) {
              <div class="main">
                @if (v.mainIcon) { <mat-icon aria-hidden="true">{{ v.mainIcon }}</mat-icon> }
                <span class="segs">@for (s of v.main; track $index) { <span class="seg">{{ s }}</span> }</span>
              </div>
            }
            @for (s of v.subs; track $index) { <div class="line">{{ s }}</div> }
            @if (v.segments.length) {
              <ol class="chain" aria-label="Tramos">
                @for (s of v.segments; track $index; let si = $index) {
                  <li class="tramo" [class.last]="s.last">
                    <span class="tnum" aria-hidden="true">{{ si + 1 }}</span>
                    <div class="tbody">
                      <div class="treps"><span class="sr-only">Tramo {{ si + 1 }}: </span>{{ s.reps }}</div>
                      @if (s.extras.length) {
                        <div class="textras">@for (x of s.extras; track $index) { <span class="tx">{{ x }}</span> }</div>
                      }
                      @if (s.note) { <div class="tnote">{{ s.note }}</div> }
                      @if (s.last) {
                        <div class="tend"><mat-icon aria-hidden="true">flag</mat-icon>Último tramo</div>
                      } @else if (s.rest) {
                        <div class="trest"><mat-icon aria-hidden="true">hourglass_bottom</mat-icon>Descanso: <b>{{ s.rest }}</b></div>
                      }
                    </div>
                  </li>
                }
              </ol>
            }
            @if (v.tempo || v.rest) {
              <div class="foot">
                @if (v.tempo) { <span><mat-icon aria-hidden="true">speed</mat-icon>Tempo <b>{{ v.tempo }}</b></span> }
                @if (v.rest) { <span><mat-icon aria-hidden="true">hourglass_bottom</mat-icon>Descanso <b>{{ v.rest }}</b></span> }
              </div>
            }
            @if (v.note) { <div class="note"><mat-icon aria-hidden="true">sticky_note_2</mat-icon><span>{{ v.note }}</span></div> }
          </li>
        }
      </ol>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    ol { list-style: none; margin: 0; padding: 0; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    .num {
      width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center;
      background: var(--blk); color: #fff; font-family: 'Sora', sans-serif; font-weight: 700; font-size: 0.78rem;
    }
    .num.sm { width: 22px; height: 22px; font-size: 0.74rem; margin-top: 1px; }

    /* Full cards (sizes of the phone mockup; a little bigger on wide screens, see below) */
    .cards { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
    .card {
      position: relative; overflow: hidden; min-width: 0; container: blk-card / inline-size;
      padding: 10px 12px 10px 16px; border-radius: 15px;
      background: var(--blk-soft); border: 1px solid var(--blk-border);
    }
    .card::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--blk); }
    .head {
      display: grid; grid-template-columns: 26px minmax(0, 1fr) auto; grid-template-areas: 'num titles badge';
      align-items: start; gap: 6px 9px; min-width: 0;
    }
    .head .num { grid-area: num; }
    .titles { grid-area: titles; min-width: 0; }
    .title { font-weight: 700; font-size: 0.875rem; line-height: 1.3; color: var(--text); overflow-wrap: break-word; }
    .sub { font-size: 0.75rem; color: var(--text-muted); line-height: 1.35; margin-top: 1px; overflow-wrap: break-word; }
    .sbadge {
      grid-area: badge; padding: 2px 9px; border-radius: 999px; white-space: nowrap;
      background: var(--blk-bg); color: var(--blk-fg); font-size: 0.72rem; font-weight: 700; line-height: 1.5;
    }
    .main {
      display: flex; align-items: center; gap: 6px; margin-top: 7px;
      font-family: 'Sora', sans-serif; font-weight: 700; font-size: 1rem; letter-spacing: -0.02em; color: var(--text);
    }
    .main mat-icon { font-size: 18px; width: 18px; height: 18px; flex-shrink: 0; color: var(--blk-fg); }
    /* Segments split by thin bars; a bar that would start a wrapped line falls outside and is clipped. */
    .segs { display: flex; flex-wrap: wrap; column-gap: 21px; row-gap: 2px; min-width: 0; overflow: hidden; }
    /* Short segments stay whole; a long one (many mini-sets, a long reps scheme) wraps instead of being cut. */
    .seg { position: relative; max-width: 100%; overflow-wrap: anywhere; }
    .seg + .seg::before {
      content: ''; position: absolute; left: -11px; top: 18%; width: 1px; height: 64%; background: var(--blk-border);
    }
    .line { margin-top: 2px; font-size: 0.78rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .foot {
      display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 7px; padding-top: 7px;
      border-top: 1px dashed var(--blk-border); font-size: 0.75rem; color: var(--text-muted);
    }
    .foot span { display: inline-flex; align-items: center; gap: 4px; }
    .foot b { color: var(--text); font-weight: 700; }
    .foot mat-icon, .note mat-icon { font-size: 15px; width: 15px; height: 15px; color: var(--blk-fg); flex-shrink: 0; }
    .note { display: flex; gap: 6px; align-items: flex-start; margin-top: 7px; font-size: 0.78rem; color: var(--text-muted); }
    .note mat-icon { margin-top: 1px; }

    /* Series encadenadas: numbered stretches joined by a line, the rest after each one under it. */
    .chain { display: flex; flex-direction: column; margin-top: 8px; }
    .tramo { position: relative; display: flex; gap: 10px; min-width: 0; padding-bottom: 8px; }
    .tramo:not(.last)::before {
      content: ''; position: absolute; left: 10px; top: 24px; bottom: 0; width: 2px; background: var(--blk-border);
    }
    .tnum {
      width: 22px; height: 22px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center;
      background: var(--blk-bg); color: var(--blk-fg); border: 1.5px solid var(--blk);
      font-family: 'Sora', sans-serif; font-weight: 700; font-size: 0.72rem;
    }
    .tramo.last .tnum { background: var(--blk); color: #fff; }
    .tbody { min-width: 0; flex: 1; padding-top: 1px; }
    .treps { font-family: 'Sora', sans-serif; font-weight: 700; font-size: 0.95rem; color: var(--text); line-height: 1.3; }
    .textras { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
    .tx {
      padding: 1px 8px; border-radius: 999px; background: var(--blk-bg); color: var(--blk-fg);
      font-size: 0.72rem; font-weight: 700; line-height: 1.6;
    }
    .tnote { margin-top: 3px; font-size: 0.78rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .trest, .tend { display: inline-flex; align-items: center; gap: 4px; margin-top: 4px; font-size: 0.78rem; color: var(--text-muted); }
    .trest b { color: var(--text); font-weight: 700; }
    .tend { padding: 1px 9px 1px 6px; border-radius: 999px; border: 1px dashed var(--blk-border); color: var(--blk-fg); font-weight: 700; }
    .trest mat-icon, .tend mat-icon { font-size: 15px; width: 15px; height: 15px; color: var(--blk-fg); }

    /* Compact rows */
    .clist { display: flex; flex-direction: column; gap: 6px; }
    .crow { display: flex; align-items: flex-start; gap: 8px; min-width: 0; font-size: 0.86rem; line-height: 1.4; }
    .ctext { min-width: 0; color: var(--text-muted); overflow-wrap: anywhere; }
    .clabel { font-weight: 700; color: var(--blk-fg); margin-right: 6px; }
    .cdetails { color: var(--text); }
    .cnote { display: block; font-size: 0.8rem; color: var(--text-subtle); }

    @media (min-width: 641px) {
      .cards { gap: 10px; }
      .card { padding: 12px 14px 12px 18px; border-radius: 16px; }
      .head { grid-template-columns: 28px minmax(0, 1fr) auto; gap: 6px 10px; }
      .card .num { width: 28px; height: 28px; font-size: 0.86rem; }
      .title { font-size: 0.95rem; }
      .sub { font-size: 0.8rem; }
      .main { margin-top: 9px; font-size: 1.08rem; }
      .line, .note { font-size: 0.84rem; }
      .treps { font-size: 1rem; }
      .trest, .tend, .tnote { font-size: 0.82rem; }
      .foot { margin-top: 9px; padding-top: 8px; font-size: 0.8rem; }
    }
    /* Narrow cards (smallest phones): the "N series" badge goes under the title so words are not cut. */
    @container blk-card (max-width: 230px) {
      .head { grid-template-columns: 26px minmax(0, 1fr); grid-template-areas: 'num titles' '. badge'; }
      .sbadge { justify-self: start; }
    }
  `,
})
export class ExerciseBlocks {
  readonly blocks = input<ExerciseBlock[] | null | undefined>([]);
  /** One line per block instead of cards. */
  readonly compact = input(false, { transform: booleanAttribute });
  readonly label = input('Bloques del ejercicio');

  readonly views = computed(() => (this.blocks() ?? []).map((b) => ({ ...blockView(b), note: b.note?.trim() || null })));

  readonly compactItems = computed(() =>
    (this.blocks() ?? []).map((b) => ({
      cls: blockMeta(b.type).cls,
      label: blockLabel(b),
      // A number never ends a line apart from its unit ("90 s", "−20 %", "2 min").
      details: blockDetails(b).replace(/(\d) (?=(s|min|%)(\s|$))/g, '$1\u00a0'),
      note: b.note?.trim() || null,
    })),
  );
}
