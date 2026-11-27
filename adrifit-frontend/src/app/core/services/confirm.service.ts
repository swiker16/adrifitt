import { Injectable, signal } from '@angular/core';

export interface ConfirmOptions {
  /** Text of the button that accepts (default: the question's verb, e.g. «Eliminar»). */
  confirmText?: string;
  cancelText?: string;
  /** Red button (default: questions that delete, discard or cancel something). */
  danger?: boolean;
}

export interface ConfirmRequest extends Required<ConfirmOptions> {
  message: string;
  resolve: (ok: boolean) => void;
}

const DANGER_VERBS = /^(eliminar|borrar|anular|descartar|devolver|quitar|cancelar|restablecer)/i;

/**
 * The app's own «¿Seguro?» dialog (ConfirmDialog, in the root component) instead of the browser's
 * confirm(), which on the installed iPhone app shows as a system alert with the site's address.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  readonly current = signal<ConfirmRequest | null>(null);

  ask(message: string, options: ConfirmOptions = {}): Promise<boolean> {
    // Another question still open (double tap): that one is answered «no».
    this.current()?.resolve(false);
    const verb = questionVerb(message);
    const confirmText = options.confirmText ?? verb ?? 'Aceptar';
    // «¿Cancelar la suscripción?» can't have two «Cancelar» buttons.
    const cancelText = options.cancelText ?? (confirmText === 'Cancelar' ? 'Volver' : 'Cancelar');
    return new Promise<boolean>((resolve) => {
      this.current.set({
        message,
        confirmText,
        cancelText,
        danger: options.danger ?? DANGER_VERBS.test(verb ?? ''),
        resolve: (ok) => {
          this.current.set(null);
          resolve(ok);
        },
      });
    });
  }
}

/** «¿Eliminar la tarea X?» → «Eliminar»; «… ¿Descartarlos?» → «Descartar». */
export function questionVerb(message: string): string | null {
  const at = message.lastIndexOf('¿');
  const word = at >= 0 ? /^[a-záéíóúñ]+/i.exec(message.slice(at + 1))?.[0] : undefined;
  if (!word) return null;
  const verb = word.replace(/(r)(l[oa]s?|me|te|se)$/i, '$1');
  return verb.charAt(0).toUpperCase() + verb.slice(1).toLowerCase();
}
