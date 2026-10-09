import { Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { A11yModule } from '@angular/cdk/a11y';
import { NotifyService } from '../../core/services/notify.service';
import {
  DEFAULT_TEMPLATES, FeedbackTemplate, MAX_TEMPLATES, insertAt, loadTemplates, saveTemplates, templateText,
} from '../utils/feedback-templates';

/**
 * Feedback box of a check-in review, the same in "Seguimientos" (mockup 22) and in the "Progreso" tab
 * of the client's file (mockup 06): template chips ("+ Buen progreso"…, editable and kept on this
 * device), the text, the draft status and "Guardar borrador" / "Enviar y siguiente". The host keeps
 * the text and the drafts; this only shows them and says what the trainer did.
 */
@Component({
  selector: 'app-report-feedback',
  imports: [FormsModule, MatIconModule, A11yModule],
  template: `
    <div class="tpl" [class.brand]="tone() === 'brand'" role="group" aria-label="Plantillas: añaden su texto al feedback">
      @for (t of templates(); track $index) {
        <button type="button" (click)="insertTemplate(t)" [title]="t.text" [disabled]="sending()">+ {{ t.label }}</button>
      }
      <button type="button" class="tpl-edit" (click)="openTemplates()" title="Editar plantillas" aria-label="Editar plantillas de feedback">
        <mat-icon aria-hidden="true">tune</mat-icon>
      </button>
    </div>
    <label class="sr-only" [for]="inputId()">Feedback para {{ firstName() || 'el cliente' }}</label>
    <textarea #box class="ta" [id]="inputId()" [rows]="rows()" maxlength="4000"
              [placeholder]="'Escribe tu feedback para ' + (firstName() || 'el cliente') + '…'"
              [value]="text()" (input)="textChange.emit($any($event.target).value)" [readOnly]="sending()"
              [attr.aria-invalid]="!!error()" [attr.aria-describedby]="error() ? inputId() + '-err' : inputId() + '-st'"></textarea>
    @if (error()) { <p class="fb-err" [id]="inputId() + '-err'" role="alert">{{ error() }}</p> }
    <div class="fb-foot">
      <span class="fb-status" [id]="inputId() + '-st'" aria-live="polite">
        @if (status()) { <mat-icon aria-hidden="true">cloud_done</mat-icon>{{ status() }} }
      </span>
      @if (canCancel()) {
        <button type="button" class="sbtn ghost" (click)="cancel.emit()" [disabled]="sending()">Cancelar</button>
      }
      <button type="button" class="sbtn" (click)="saveDraft.emit()" [disabled]="sending() || !text().trim()">Guardar borrador</button>
      <button type="button" class="sbtn primary" (click)="send.emit()" [disabled]="sending()">
        <mat-icon aria-hidden="true">send</mat-icon>{{ sending() ? 'Enviando…' : sendLabel() }}
      </button>
    </div>

    @if (tplEdit(); as list) {
      <div class="modal-backdrop" (click)="tplEdit.set(null)">
        <div class="modal" (click)="$event.stopPropagation()" role="dialog" aria-modal="true" aria-labelledby="tpl-title"
             cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (keydown.escape)="tplEdit.set(null)">
          <div class="modal-head">
            <h2 id="tpl-title">Plantillas de feedback</h2>
            <button type="button" class="modal-close" (click)="tplEdit.set(null)" aria-label="Cerrar"><mat-icon>close</mat-icon></button>
          </div>
          <form (ngSubmit)="saveTemplateList()">
            <div class="modal-body tpl-body">
              <p class="tpl-help">Textos que añades al feedback con un toque. <b>{{ '{' }}nombre{{ '}' }}</b> se cambia por el nombre del cliente. Se guardan en este equipo.</p>
              @for (t of list; track $index; let i = $index) {
                <fieldset class="tpl-item">
                  <legend class="sr-only">Plantilla {{ i + 1 }}</legend>
                  <div class="field">
                    <label [for]="'tpl-l' + i">Botón</label>
                    <input [id]="'tpl-l' + i" [name]="'label' + i" maxlength="30" [(ngModel)]="t.label" placeholder="Buen progreso" />
                  </div>
                  <div class="field">
                    <label [for]="'tpl-t' + i">Texto</label>
                    <textarea [id]="'tpl-t' + i" [name]="'text' + i" rows="2" maxlength="600" [(ngModel)]="t.text"></textarea>
                  </div>
                  <button type="button" class="sbtn ghost danger tpl-del" (click)="removeTemplate(i)" [attr.aria-label]="'Quitar la plantilla ' + (t.label || (i + 1))">
                    <mat-icon aria-hidden="true">delete_outline</mat-icon>Quitar
                  </button>
                </fieldset>
              }
              <div class="tpl-add">
                <button type="button" class="sbtn" (click)="addTemplate()" [disabled]="list.length >= maxTemplates"><mat-icon aria-hidden="true">add</mat-icon>Añadir plantilla</button>
                <button type="button" class="link" (click)="restoreTemplates()">Volver a las de ejemplo</button>
              </div>
            </div>
            <div class="modal-foot">
              <button type="button" class="btn btn-outline" (click)="tplEdit.set(null)">Cancelar</button>
              <button type="submit" class="btn btn-primary">Guardar plantillas</button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    mat-icon { flex-shrink: 0; }

    .tpl { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .tpl button {
      font: inherit; font-size: 0.75rem; font-weight: 600; padding: 5px 10px; border-radius: 999px; cursor: pointer;
      border: 1px dashed var(--violet-border); color: var(--violet-fg); background: var(--violet-bg);
      transition: background 0.2s, border-color 0.2s;
      &:hover:not(:disabled) { border-style: solid; }
      &:disabled { opacity: 0.55; cursor: default; }
    }
    .tpl.brand button:not(.tpl-edit) { border-color: var(--brand-400); color: var(--brand-fg); background: var(--brand-50); }
    .tpl .tpl-edit {
      display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 9px;
      background: transparent; color: var(--text-subtle);
      mat-icon { font-size: 17px; width: 17px; height: 17px; }
      &:hover { background: var(--ink-100); color: var(--text); }
    }
    @media (pointer: coarse) {
      .tpl button { min-height: 44px; padding: 5px 12px; }
      .tpl .tpl-edit { width: 44px; height: 44px; }
    }

    .ta {
      display: block; width: 100%; margin-top: 8px; min-height: 92px; resize: vertical; padding: 12px 14px; border-radius: 14px;
      border: 1.5px solid var(--border-strong); background: var(--surface); color: var(--text); font: inherit; font-size: 0.84375rem;
      line-height: 1.5; outline: none; transition: border-color 0.2s, box-shadow 0.2s;
      &::placeholder { color: var(--text-subtle); }
      &:focus { border-color: var(--brand-400); box-shadow: var(--ring); }
      &[aria-invalid='true'] { border-color: var(--danger); }
    }
    .fb-err { margin: 6px 0 0; font-size: 0.78125rem; font-weight: 500; color: var(--danger-fg); }
    .fb-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
    .fb-status {
      margin-right: auto; display: inline-flex; align-items: center; gap: 4px; min-height: 1em; font-size: 0.75rem; color: var(--text-subtle);
      mat-icon { font-size: 15px; width: 15px; height: 15px; color: var(--success); }
    }

    .sbtn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0 14px;
      border-radius: 11px; border: 1px solid var(--border); background: var(--surface); color: var(--text);
      font: inherit; font-size: 0.8125rem; font-weight: 600; white-space: nowrap; cursor: pointer;
      transition: background 0.2s, border-color 0.2s, box-shadow 0.2s, transform 0.15s var(--ease);
      mat-icon { font-size: 18px; width: 18px; height: 18px; }
      &:hover:not(:disabled) { border-color: var(--border-strong); background: var(--surface-2); }
      &:active:not(:disabled) { transform: scale(0.98); }
      &:disabled { opacity: 0.55; cursor: not-allowed; }
      &.primary {
        background: var(--brand-gradient); color: var(--on-dark-1); border-color: transparent;
        box-shadow: inset 0 1px 0 color-mix(in srgb, var(--on-dark-1) 25%, transparent), 0 8px 20px -10px var(--brand);
        &:hover:not(:disabled) { background: var(--brand-gradient); box-shadow: var(--brand-glow); }
      }
      &.ghost { border-color: transparent; background: transparent; color: var(--text-muted); }
      &.ghost:hover:not(:disabled) { background: var(--ink-100); color: var(--text); }
      &.danger { color: var(--danger-fg); }
    }
    @media (pointer: coarse) { .sbtn { min-height: 44px; } }

    .link {
      display: inline-flex; align-items: center; gap: 4px; padding: 0; border: 0; background: none; cursor: pointer;
      font: inherit; font-weight: 600; color: var(--brand-fg);
      &:hover { color: var(--brand); }
    }
    .tpl-body { display: flex; flex-direction: column; gap: 12px; }
    .tpl-help { margin: 0; font-size: 0.84rem; color: var(--text-muted); }
    .tpl-item {
      margin: 0; padding: 12px; border: 1px solid var(--border); border-radius: var(--radius-md);
      display: grid; grid-template-columns: minmax(0, 160px) minmax(0, 1fr); gap: 10px; align-items: start;
    }
    .tpl-item .field textarea { min-height: 60px; }
    .tpl-del { grid-column: 1 / -1; justify-self: end; }
    .tpl-add { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    @media (max-width: 560px) {
      .tpl-item { grid-template-columns: 1fr; }
      .fb-foot .sbtn.primary { flex: 1 1 auto; }
      .fb-status { flex-basis: 100%; }
    }
  `,
})
export class ReportFeedback {
  private readonly notify = inject(NotifyService);

  /** The feedback being written (the host's draft). */
  readonly text = input.required<string>();
  /** Client's first name ("{nombre}" in the templates, placeholder). */
  readonly firstName = input<string | null | undefined>(null);
  readonly error = input<string | null>(null);
  /** "Borrador guardado · hace 4 s" (null = nothing to say). */
  readonly status = input<string | null>(null);
  readonly sending = input(false);
  readonly sendLabel = input('Enviar');
  /** Editing a feedback already sent: "Cancelar" goes back to it. */
  readonly canCancel = input(false);
  /** Colour of the template chips: violet in the client's file (06), brand in Seguimientos (22). */
  readonly tone = input<'violet' | 'brand'>('violet');
  readonly inputId = input('fb-text');
  readonly rows = input(4);

  readonly textChange = output<string>();
  readonly saveDraft = output<void>();
  readonly send = output<void>();
  readonly cancel = output<void>();

  readonly maxTemplates = MAX_TEMPLATES;
  readonly templates = signal<FeedbackTemplate[]>(loadTemplates());
  /** Copy of the templates being edited in the dialog (null = closed). */
  readonly tplEdit = signal<FeedbackTemplate[] | null>(null);
  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');

  focus(): void {
    this.box()?.nativeElement.focus();
  }

  /** Adds the template's text where the cursor is (or at the end) and leaves the cursor after it. */
  insertTemplate(t: FeedbackTemplate): void {
    const el = this.box()?.nativeElement;
    const text = this.text();
    const focused = !!el && document.activeElement === el;
    const start = focused ? el!.selectionStart : text.length;
    const end = focused ? el!.selectionEnd : text.length;
    const result = insertAt(text, templateText(t, this.firstName()), start, end);
    this.textChange.emit(result.text);
    setTimeout(() => {
      const box = this.box()?.nativeElement;
      if (!box) return;
      box.focus();
      box.setSelectionRange(result.caret, result.caret);
    });
  }

  // ── Templates dialog ──

  openTemplates(): void {
    this.tplEdit.set(this.templates().map((t) => ({ ...t })));
  }

  addTemplate(): void {
    this.tplEdit.update((list) => (list && list.length < MAX_TEMPLATES ? [...list, { label: '', text: '' }] : list));
  }

  removeTemplate(i: number): void {
    this.tplEdit.update((list) => (list ? list.filter((_, k) => k !== i) : list));
  }

  restoreTemplates(): void {
    this.tplEdit.set(DEFAULT_TEMPLATES.map((t) => ({ ...t })));
  }

  saveTemplateList(): void {
    const list = (this.tplEdit() ?? [])
      .map((t) => ({ label: t.label.trim(), text: t.text.trim() }))
      .filter((t) => t.label && t.text);
    if (!saveTemplates(list)) {
      this.notify.error('No se pudieron guardar las plantillas en este equipo.');
      return;
    }
    this.templates.set(list);
    this.tplEdit.set(null);
    this.notify.success('Plantillas guardadas en este equipo.');
  }
}
