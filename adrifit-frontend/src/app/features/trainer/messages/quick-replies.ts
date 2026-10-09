/**
 * Quick replies of the trainer's chat (spec 21): three fixed ones plus his own, kept on this device
 * (localStorage, per user) in this first version. Pressing one puts its text in the message box.
 */
export interface QuickReply {
  id: string;
  /** What the pill shows (an emoji and a few words). */
  label: string;
  /** Text put in the message box. */
  text: string;
  /** His own: can be deleted. */
  custom?: boolean;
}

export const LABEL_MAX = 30;
export const TEXT_MAX = 2000;
const MAX_CUSTOM = 12;

export const DEFAULT_REPLIES: QuickReply[] = [
  { id: 'good-job', label: '👍 ¡Buen trabajo!', text: '¡Buen trabajo! 💪' },
  {
    id: 'ask-video',
    label: '🎥 Pídele un vídeo',
    text: '¿Me mandas un vídeo de la próxima serie, grabado de perfil? Súbelo en Técnica y lo miramos.',
  },
  {
    id: 'new-routine',
    label: '📋 Nueva rutina lista',
    text: 'Ya tienes la rutina nueva en la app. Échale un vistazo y me cuentas si te surge alguna duda.',
  },
];

function storageKey(): string {
  let user = 'anon';
  try {
    const raw = localStorage.getItem('adrifit_user');
    if (raw) user = String(JSON.parse(raw).userId ?? 'anon');
  } catch {
    /* no storage: per-device default */
  }
  return `adrifit_quick_replies_${user}`;
}

export function loadCustomReplies(): QuickReply[] {
  try {
    const raw = localStorage.getItem(storageKey());
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter((r): r is QuickReply => !!r && typeof r.id === 'string' && typeof r.label === 'string' && typeof r.text === 'string')
      .slice(0, MAX_CUSTOM)
      .map((r) => ({ id: r.id, label: r.label.slice(0, LABEL_MAX), text: r.text.slice(0, TEXT_MAX), custom: true }));
  } catch {
    return [];
  }
}

export function saveCustomReplies(list: QuickReply[]): boolean {
  try {
    const plain = list.slice(0, MAX_CUSTOM).map(({ id, label, text }) => ({ id, label, text }));
    if (plain.length) localStorage.setItem(storageKey(), JSON.stringify(plain));
    else localStorage.removeItem(storageKey());
    return true;
  } catch {
    return false;
  }
}

export const canAddMore = (list: QuickReply[]) => list.length < MAX_CUSTOM;

/** Puts a reply in the message box: alone if it is empty, after what was written otherwise. */
export function insertReply(current: string, text: string): string {
  const trimmed = current.replace(/\s+$/, '');
  return (trimmed ? `${trimmed} ${text}` : text).slice(0, TEXT_MAX);
}
