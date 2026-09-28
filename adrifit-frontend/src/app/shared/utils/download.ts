/** Saves a Blob received from the API (PDFs, documents) as a file. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a Blob in a new tab (e.g. inline PDF preview). */
export function openBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Human readable message for a failed API call, saying what went wrong:
 * - the server's own message when it sent one (already in Spanish, e.g. "Indica el peso");
 * - otherwise the kind of failure (no internet, server down, session expired, file too big…),
 *   after the screen's own context ("No se pudo guardar el entreno. No tienes conexión…").
 */
export function apiErrorMessage(err: unknown, fallback = 'Ha ocurrido un error. Inténtalo de nuevo.'): string {
  const e = err as { status?: number; error?: unknown };
  const status = e?.status;
  const body = e?.error as { message?: string; fieldErrors?: Record<string, string> } | null | undefined;
  if (status !== 0 && body && typeof body === 'object' && !(body instanceof Blob)) {
    const fields = body.fieldErrors ? Object.values(body.fieldErrors).filter(Boolean) : [];
    if (fields.length > 1) return `${fields[0]} (y ${fields.length - 1} ${fields.length === 2 ? 'dato más' : 'datos más'} por revisar)`;
    if (fields.length === 1) return fields[0];
    const message = body.message;
    if (message && !GENERIC_SERVER_MESSAGES.has(message)) return message;
  }
  const reason = failureReason(status);
  if (!reason) return fallback;
  // Generic fallback: the reason alone reads better than "Ha ocurrido un error. No tienes conexión…".
  return fallback === DEFAULT_FALLBACK ? reason : `${fallback.replace(/[.\s]+$/, '')}. ${reason}`;
}

const DEFAULT_FALLBACK = 'Ha ocurrido un error. Inténtalo de nuevo.';
/** Old English / empty messages that don't tell the user anything. */
const GENERIC_SERVER_MESSAGES = new Set(['Unexpected error', 'Access denied', 'Validation failed', 'Resource not found', 'Forbidden', 'Unauthorized', 'Not Found', 'Internal Server Error']);

/** What happened, from the HTTP status (null when the status alone says nothing useful). */
export function failureReason(status: number | undefined): string | null {
  switch (status) {
    case 0:
      return typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'No tienes conexión a internet. Revisa tu conexión y vuelve a intentarlo.'
        : 'No se puede conectar con el servidor. Inténtalo de nuevo en unos minutos.';
    case 401:
      return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
    case 403:
      return 'No tienes permiso para hacer esto.';
    case 404:
      return 'No se ha encontrado (puede que se haya eliminado).';
    case 408:
    case 504:
      return 'El servidor ha tardado demasiado en responder. Inténtalo de nuevo.';
    case 413:
      return 'El archivo es demasiado grande. Prueba con uno más pequeño.';
    case 429:
      return 'Demasiados intentos seguidos. Espera un momento y vuelve a intentarlo.';
    case 502:
    case 503:
      return 'El servidor no está disponible ahora mismo. Inténtalo de nuevo en unos minutos.';
    default:
      return status !== undefined && status >= 500 ? 'Ha fallado algo en el servidor. Inténtalo de nuevo en unos minutos.' : null;
  }
}

/** yyyy-MM-dd of a Date in local time (for <input type="date"> and API LocalDate params). */
export function isoDate(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
