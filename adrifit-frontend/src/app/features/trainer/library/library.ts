import { WorkoutLevel } from '../../../shared/models/workout.model';

/**
 * Helpers of the trainer's library (routines and diets): colour and icon of each card by its objective,
 * the filter chips, levels and "Editada hace…". Objectives are free text, so they are read by keywords
 * (lower case, without accents).
 */

/** Colours of the cards' icon (styles: `.tone-<tone>` in _library-list.scss). */
export type Tone = 'brand' | 'info' | 'success' | 'violet' | 'warning' | 'danger';

export interface Visual {
  icon: string;
  tone: Tone;
}

interface Kind extends Visual {
  words: string[];
}

/** Lower case and without accents: "Pérdida de GRASA" → "perdida de grasa". */
export function normalize(text: string | null | undefined): string {
  return (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function hasAny(text: string, words: string[]): boolean {
  return words.some((w) => text.includes(w));
}

// Checked in this order: "Híbrida fuerza + running" is endurance, "Glúteo y pierna" with objective
// "Hipertrofia" is glutes, "Casa con mancuernas" is home training.
const WORKOUT_KINDS: Kind[] = [
  { icon: 'home', tone: 'warning', words: ['casa', 'sin gimnasio', 'domicilio', 'sin material'] },
  { icon: 'directions_run', tone: 'danger', words: ['running', 'correr', 'carrera', 'resistencia', 'rendimiento', 'hibrid', 'cardio', 'maraton', 'triatlon', 'hyrox'] },
  { icon: 'sports_gymnastics', tone: 'violet', words: ['gluteo', 'movilidad', 'flexibilidad', 'pilates', 'yoga', 'calistenia'] },
  { icon: 'local_fire_department', tone: 'success', words: ['grasa', 'perdida', 'definicion', 'adelgaz', 'perder peso', 'deficit', 'quema'] },
  { icon: 'bolt', tone: 'info', words: ['fuerza', 'powerlifting', '5x5', '5×5', 'potencia'] },
  { icon: 'fitness_center', tone: 'brand', words: ['hipertrofia', 'volumen', 'masa muscular', 'musculo'] },
];

const DIET_KINDS: Kind[] = [
  { icon: 'eco', tone: 'violet', words: ['vegan', 'vegetarian', 'plant', 'sin carne'] },
  { icon: 'local_fire_department', tone: 'success', words: ['grasa', 'perdida', 'definicion', 'adelgaz', 'perder peso', 'deficit', 'hipocalorica'] },
  { icon: 'trending_up', tone: 'brand', words: ['volumen', 'ganar', 'masa', 'superavit', 'subir peso', 'hipercalorica'] },
  { icon: 'balance', tone: 'info', words: ['mantenimiento', 'mantener', 'recomposicion', 'normocalorica'] },
  { icon: 'directions_run', tone: 'danger', words: ['rendimiento', 'deport', 'competicion', 'resistencia', 'running'] },
];

/** Icon and colour of a routine card, by the words of its objective and name ("Glúteo y pierna" · Hipertrofia → glutes). */
export function workoutVisual(name: string, objective: string | null | undefined): Visual {
  return visualOf(WORKOUT_KINDS, name, objective) ?? { icon: 'fitness_center', tone: 'brand' };
}

/** Icon and colour of a diet card. */
export function dietVisual(name: string, objective: string | null | undefined): Visual {
  return visualOf(DIET_KINDS, name, objective) ?? { icon: 'restaurant', tone: 'warning' };
}

function visualOf(kinds: Kind[], name: string, objective: string | null | undefined): Visual | null {
  const text = `${normalize(objective)} ${normalize(name)}`;
  const kind = kinds.find((k) => hasAny(text, k.words));
  return kind ? { icon: kind.icon, tone: kind.tone } : null;
}

/** A filter chip: matches by keywords in the name or objective (and, for routines, by level). */
export interface LibraryFilter {
  key: string;
  label: string;
  words?: string[];
  level?: WorkoutLevel;
}

export const WORKOUT_FILTERS: LibraryFilter[] = [
  { key: 'all', label: 'Todas' },
  { key: 'hypertrophy', label: 'Hipertrofia', words: ['hipertrofia', 'volumen', 'masa muscular'] },
  { key: 'strength', label: 'Fuerza', words: ['fuerza', 'powerlifting', '5x5', '5×5'] },
  { key: 'fat-loss', label: 'Pérdida de grasa', words: ['grasa', 'perdida', 'definicion', 'adelgaz', 'perder peso', 'deficit'] },
  { key: 'beginner', label: 'Principiante', level: 'BEGINNER', words: ['principiante', 'iniciacion'] },
];

export const DIET_FILTERS: LibraryFilter[] = [
  { key: 'all', label: 'Todas' },
  { key: 'fat-loss', label: 'Pérdida de grasa', words: ['grasa', 'perdida', 'definicion', 'adelgaz', 'perder peso', 'deficit', 'hipocalorica'] },
  { key: 'gain', label: 'Volumen', words: ['volumen', 'ganar', 'masa', 'superavit', 'subir peso', 'hipercalorica'] },
  { key: 'maintenance', label: 'Mantenimiento', words: ['mantenimiento', 'mantener', 'recomposicion', 'normocalorica'] },
];

/**
 * The item passes the chip: "Todas" always; a level chip by the level (or, for routines without level,
 * by the words); the rest by the words in the name or objective.
 */
export function passesFilter(filter: LibraryFilter, name: string, objective: string | null | undefined,
                             level?: WorkoutLevel | null): boolean {
  if (filter.key === 'all') return true;
  if (filter.level && level) return level === filter.level;
  const text = `${normalize(name)} ${normalize(objective)}`;
  return hasAny(text, filter.words ?? []);
}

/** The search box: every word typed must be in the name or the objective (accents and case ignored). */
export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = fields.map(normalize).join(' ');
  return words.every((w) => text.includes(w));
}

export const LEVEL_LABELS: Record<WorkoutLevel, string> = {
  BEGINNER: 'Principiante',
  INTERMEDIATE: 'Intermedio',
  ADVANCED: 'Avanzado',
};

/** "Editada hoy", "Editada ayer", "Editada hace 3 días", "… hace 2 semanas", "… hace 1 mes". */
export function editedAgo(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return 'Editada hoy';
  if (days === 1) return 'Editada ayer';
  if (days < 7) return `Editada hace ${days} días`;
  if (days < 30) {
    const w = Math.floor(days / 7);
    return `Editada hace ${w} ${w === 1 ? 'semana' : 'semanas'}`;
  }
  if (days < 365) {
    const m = Math.floor(days / 30);
    return `Editada hace ${m} ${m === 1 ? 'mes' : 'meses'}`;
  }
  const y = Math.floor(days / 365);
  return `Editada hace ${y} ${y === 1 ? 'año' : 'años'}`;
}

/** "07/10/2026, 18:20" (title of "Editada hace…"). */
export function fullDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "1 plantilla", "12 plantillas". */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const AVATAR_TONES = ['violet', 'info', 'success', 'danger', 'brand'];

/** Same colour for the same client everywhere (also in the routine and diet details). */
export function avatarTone(clientId: number): string {
  return 'tone-' + AVATAR_TONES[Math.abs(clientId) % AVATAR_TONES.length];
}
