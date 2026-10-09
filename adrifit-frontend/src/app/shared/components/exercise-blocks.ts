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
    .num {
      width: 28px; height: 28px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center;
      background: var(--blk); color: #fff; font-family: 'Sora', sans-serif; font-weight: 700; font-size: 0.86rem;
    }
    .num.sm { width: 22px; height: 22px; font-size: 0.74rem; margin-top: 1px; }

    /* Full cards */
    .cards { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
    .card {
      position: relative; overflow: hidden; min-width: 0; container: blk-card / inline-size;
      padding: 13px 14px 12px 18px; border-radius: 16px;
      background: var(--blk-soft); border: 1px solid var(--blk-border);
    }
    .card::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--blk); }
    .head {
      display: grid; grid-template-columns: 28px minmax(0, 1fr) auto; grid-template-areas: 'num titles badge';
      align-items: start; gap: 6px 10px; min-width: 0;
    }
    .head .num { grid-area: num; }
    .titles { grid-area: titles; min-width: 0; }
    .title { font-weight: 700; font-size: 0.95rem; line-height: 1.3; color: var(--text); overflow-wrap: break-word; }
    .sub { font-size: 0.8rem; color: var(--text-muted); line-height: 1.35; margin-top: 1px; overflow-wrap: break-word; }
    .sbadge {
      grid-area: badge; padding: 3px 10px; border-radius: 999px; white-space: nowrap;
      background: var(--blk-bg); color: var(--blk-fg); font-size: 0.74rem; font-weight: 700; line-height: 1.5;
    }
    .main {
      display: flex; align-items: center; gap: 6px; margin-top: 10px;
      font-family: 'Sora', sans-serif; font-weight: 700; font-size: 1.12rem; letter-spacing: -0.02em; color: var(--text);
    }
    .main mat-icon { font-size: 20px; width: 20px; height: 20px; flex-shrink: 0; color: var(--blk-fg); }
    /* Segments split by thin bars; a bar that would start a wrapped line falls outside and is clipped. */
    .segs { display: flex; flex-wrap: wrap; column-gap: 21px; row-gap: 2px; min-width: 0; overflow: hidden; }
    /* Short segments stay whole; a long one (many mini-sets, a long reps scheme) wraps instead of being cut. */
    .seg { position: relative; max-width: 100%; overflow-wrap: anywhere; }
    .seg + .seg::before {
      content: ''; position: absolute; left: -11px; top: 18%; width: 1px; height: 64%; background: var(--blk-border);
    }
    .line { margin-top: 3px; font-size: 0.85rem; color: var(--text-muted); overflow-wrap: anywhere; }
    .main + .line { margin-top: 4px; }
    .foot {
      display: flex; flex-wrap: wrap; gap: 6px 18px; margin-top: 10px; padding-top: 9px;
      border-top: 1px dashed var(--blk-border); font-size: 0.82rem; color: var(--text-muted);
    }
    .foot span { display: inline-flex; align-items: center; gap: 5px; }
    .foot b { color: var(--text); font-weight: 700; }
    .foot mat-icon, .note mat-icon { font-size: 16px; width: 16px; height: 16px; color: var(--blk-fg); flex-shrink: 0; }
    .note { display: flex; gap: 6px; align-items: flex-start; margin-top: 8px; font-size: 0.82rem; color: var(--text-muted); }
    .note mat-icon { margin-top: 1px; }

    /* Compact rows */
    .clist { display: flex; flex-direction: column; gap: 6px; }
    .crow { display: flex; align-items: flex-start; gap: 8px; min-width: 0; font-size: 0.86rem; line-height: 1.4; }
    .ctext { min-width: 0; color: var(--text-muted); overflow-wrap: anywhere; }
    .clabel { font-weight: 700; color: var(--blk-fg); margin-right: 6px; }
    .cdetails { color: var(--text); }
    .cnote { display: block; font-size: 0.8rem; color: var(--text-subtle); }

    @media (max-width: 640px) {
      .card { padding: 12px 12px 11px 16px; }
      .main { font-size: 1.02rem; }
      .segs { column-gap: 17px; }
      .seg + .seg::before { left: -9px; }
    }
    /* Narrow cards (smallest phones): the "N series" badge goes under the title so words are not cut. */
    @container blk-card (max-width: 230px) {
      .head { grid-template-columns: 28px minmax(0, 1fr); grid-template-areas: 'num titles' '. badge'; }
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
