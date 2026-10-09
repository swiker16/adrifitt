/** Helpers of "Mi reseña" (client): the question over the stars, the ideas and the live preview. */

export interface ReviewIdea {
  label: string;
  /** Sentence added to the text when the idea is tapped (the client edits it afterwards). */
  phrase: string;
}

/** "Ideas para empezar": only help to write, they are not saved apart from the text. */
export const REVIEW_IDEAS: readonly ReviewIdea[] = [
  { label: 'Resultados', phrase: 'He notado resultados reales desde las primeras semanas.' },
  { label: 'Cercanía', phrase: 'Lo mejor es la cercanía: Adri responde rápido y está pendiente de todo.' },
  { label: 'Dieta flexible', phrase: 'La dieta es flexible y fácil de seguir, sin pasar hambre.' },
  { label: 'Rutinas', phrase: 'Las rutinas están pensadas para mí y se adaptan a mi nivel.' },
  { label: 'Seguimiento', phrase: 'El seguimiento de cada semana me ayuda a ser constante.' },
];

/** Whole calendar months from `since` (ISO date or date-time) to `now`; null when unknown. */
export function monthsSince(since: string | null | undefined, now = new Date()): number | null {
  if (!since) return null;
  const d = new Date(since.length === 10 ? `${since}T00:00:00` : since);
  if (Number.isNaN(d.getTime())) return null;
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months--;
  return Math.max(0, months);
}

/** "¿Cómo valoras estos 4 meses con Adri?" (first weeks, first month or unknown read naturally too). */
export function ratingQuestion(months: number | null): string {
  if (months === null) return '¿Cómo valoras tu experiencia con Adri?';
  if (months < 1) return '¿Cómo valoras tus primeras semanas con Adri?';
  if (months === 1) return '¿Cómo valoras este primer mes con Adri?';
  return `¿Cómo valoras estos ${months} meses con Adri?`;
}

/** Name the review is signed with, as the server stores it: "Laura M.". */
export function reviewAuthor(firstName: string | null | undefined, lastName: string | null | undefined): string {
  const first = (firstName ?? '').trim();
  const last = (lastName ?? '').trim();
  return last ? `${first} ${last[0].toUpperCase()}.`.trim() : first;
}

/** "LM" for the avatar of the preview. */
export function initialsOf(firstName: string | null | undefined, lastName: string | null | undefined): string {
  return [firstName, lastName]
    .map((s) => (s ?? '').trim()[0] ?? '')
    .join('')
    .toUpperCase();
}

/** "Plan Premium" (plan names are usually just "Premium", "Básica"…); null without a plan. */
export function planLabel(name: string | null | undefined): string | null {
  const n = name?.trim();
  if (!n) return null;
  return /^plan\b/i.test(n) ? n : `Plan ${n}`;
}

/** The idea counts as chosen while its sentence is still in the text. */
export function hasIdea(text: string, idea: ReviewIdea): boolean {
  return text.includes(idea.phrase);
}

/**
 * Tapping an idea: adds its sentence (it starts the text when empty) or, when it is already there,
 * takes it out again. Returns null when the sentence does not fit in `max` characters.
 */
export function toggleIdea(text: string, idea: ReviewIdea, max: number): string | null {
  if (hasIdea(text, idea)) {
    return text
      .replace(idea.phrase, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ +\n/g, '\n')
      .replace(/\n +/g, '\n')
      .trim();
  }
  const base = text.replace(/\s+$/, '');
  const next = base ? `${base} ${idea.phrase}` : idea.phrase;
  return next.length > max ? null : next;
}
