/**
 * Feedback templates of the check-in review ("+ Buen progreso", "+ Subir carga"…): short texts the trainer
 * inserts in the feedback with one tap. First version: kept on this device (localStorage, per trainer
 * account); they could move to the server (AppSetting) later.
 */
export interface FeedbackTemplate {
  label: string;
  text: string;
}

const KEY = 'adrifit_feedback_templates_';
export const MAX_TEMPLATES = 12;

/** "{nombre}" is replaced by the client's first name when inserted. */
export const DEFAULT_TEMPLATES: FeedbackTemplate[] = [
  { label: 'Buen progreso', text: '¡Muy buena semana, {nombre}! Se nota el progreso, sigue así.' },
  { label: 'Subir carga', text: 'A partir del lunes subimos 2,5 kg en los básicos si completas todas las series con RIR 2.' },
  { label: 'Ajustar dieta', text: 'Vamos a ajustar la dieta: esta semana te la actualizo en la app.' },
  { label: 'Pedir vídeo', text: '¿Me mandas un vídeo de perfil del ejercicio principal para revisar la técnica?' },
];

function userKey(): string {
  try {
    const raw = localStorage.getItem('adrifit_user');
    return KEY + (raw ? String(JSON.parse(raw).userId ?? 'anon') : 'anon');
  } catch {
    return KEY + 'anon';
  }
}

export function loadTemplates(): FeedbackTemplate[] {
  try {
    const raw = localStorage.getItem(userKey());
    if (!raw) return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
    const list = JSON.parse(raw) as FeedbackTemplate[];
    if (!Array.isArray(list)) return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
    return list
      .filter((t) => t && typeof t.label === 'string' && typeof t.text === 'string' && t.label.trim() && t.text.trim())
      .slice(0, MAX_TEMPLATES);
  } catch {
    return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
  }
}

/** False when the device didn't keep them (storage full or blocked). */
export function saveTemplates(list: FeedbackTemplate[]): boolean {
  try {
    localStorage.setItem(userKey(), JSON.stringify(list.slice(0, MAX_TEMPLATES)));
    return true;
  } catch {
    return false;
  }
}

/** Text of a template for a client ("{nombre}" → "Laura"). */
export function templateText(t: FeedbackTemplate, firstName: string | null | undefined): string {
  return t.text.replace(/\{nombre\}/gi, (firstName ?? '').trim() || '').replace(/,\s*!/g, '!').trim();
}

/**
 * Inserts `piece` in `text` at the cursor (start…end selected), with a space or a line break between it
 * and what is around. Returns the new text and where the cursor goes.
 */
export function insertAt(text: string, piece: string, start: number, end: number): { text: string; caret: number } {
  const s = Math.max(0, Math.min(start, text.length));
  const e = Math.max(s, Math.min(end, text.length));
  const before = text.slice(0, s);
  const after = text.slice(e);
  const lead = !before || /\s$/.test(before) ? '' : /[.!?…]$/.test(before.trimEnd()) ? ' ' : '\n';
  const trail = !after || /^\s/.test(after) ? '' : ' ';
  const next = before + lead + piece + trail + after;
  return { text: next, caret: (before + lead + piece).length };
}
