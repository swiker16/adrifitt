import { TechniqueVideo } from '../../../shared/models/video.model';
import { ExerciseProgress, WorkoutLog } from '../../../shared/models/workout-log.model';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Exercise names are free text: compare them without accents, case or extra spaces. */
export function normalizeExercise(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function sameExercise(a: string, b: string): boolean {
  return normalizeExercise(a) === normalizeExercise(b);
}

/** The trainer's demonstration videos of one exercise («Enviado a N»). */
export interface ExampleGroup {
  key: string;
  exerciseName: string;
  /** The most recent one: the one sent again. */
  latest: TechniqueVideo;
  clientIds: Set<number>;
}

export function groupExamples(videos: TechniqueVideo[]): ExampleGroup[] {
  const byKey = new Map<string, ExampleGroup>();
  for (const v of videos) {
    if (v.source !== 'TRAINER') continue;
    const key = normalizeExercise(v.exerciseName);
    const g = byKey.get(key);
    if (!g) {
      byKey.set(key, { key, exerciseName: v.exerciseName, latest: v, clientIds: new Set([v.clientId]) });
    } else {
      g.clientIds.add(v.clientId);
      if (v.createdAt > g.latest.createdAt) {
        g.latest = v;
        g.exerciseName = v.exerciseName;
      }
    }
  }
  return [...byKey.values()].sort((a, b) => b.clientIds.size - a.clientIds.size || b.latest.createdAt.localeCompare(a.latest.createdAt));
}

/** How long a video has been waiting, coloured from 24 h (amber) and 48 h (red). */
export interface Waiting {
  text: string;
  tone: 'danger' | 'warning' | 'muted';
}

export function waiting(createdAt: string, now = Date.now()): Waiting {
  const at = new Date(createdAt);
  const ms = Math.max(0, now - at.getTime());
  if (ms >= 2 * DAY) return { text: `Esperando ${Math.floor(ms / DAY)} días`, tone: 'danger' };
  if (ms >= DAY) {
    const yesterday = dayDiff(at, new Date(now)) === 1;
    return { text: yesterday ? `Ayer, ${hhmm(at)}` : 'Esperando 1 día', tone: 'warning' };
  }
  if (ms >= HOUR) return { text: `Hace ${Math.floor(ms / HOUR)} h`, tone: 'muted' };
  const min = Math.floor(ms / 60_000);
  return { text: min < 1 ? 'Ahora mismo' : `Hace ${min} min`, tone: 'muted' };
}

/** «2 días», «5 h», «20 min»: for «el más antiguo, desde hace …». */
export function ago(iso: string, now = Date.now()): string {
  const ms = Math.max(0, now - new Date(iso).getTime());
  if (ms >= DAY) {
    const d = Math.floor(ms / DAY);
    return d === 1 ? '1 día' : `${d} días`;
  }
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

/** «hoy», «ayer», «el lunes», «el 3 oct». */
export function relDay(iso: string, now = Date.now()): string {
  const at = new Date(iso);
  const diff = dayDiff(at, new Date(now));
  if (diff <= 0) return 'hoy';
  if (diff === 1) return 'ayer';
  if (diff < 7) return `el ${WEEKDAYS[at.getDay()]}`;
  return `el ${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

/** «hoy a las 10:12», «ayer a las 19:40», «el 3 oct a las 9:05». */
export function relDateTime(iso: string, now = Date.now()): string {
  return `${relDay(iso, now)} a las ${hhmm(new Date(iso))}`;
}

function hhmm(d: Date): string {
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Calendar days between two dates (local time). */
function dayDiff(a: Date, b: Date): number {
  const da = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const db = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return Math.round((db - da) / DAY);
}

/** What the client has logged of the video's exercise. */
export interface ExerciseContext {
  /** Heaviest set of the last session with this exercise. */
  last: { weightKg: number; reps: number | null; rir: number | null; date: string } | null;
  /** Best estimated 1RM of all the sessions (Epley, from the API). */
  oneRepMaxKg: number | null;
}

function matches(logged: string, exercise: string): boolean {
  const a = normalizeExercise(logged);
  const b = normalizeExercise(exercise);
  return a === b;
}

/** Exact name first; if nothing matches, a name that contains the other («Sentadilla» ↔ «Sentadilla trasera»). */
function pick<T>(items: T[], name: (t: T) => string, exercise: string): T[] {
  const exact = items.filter((i) => matches(name(i), exercise));
  if (exact.length) return exact;
  const b = normalizeExercise(exercise);
  return b.length < 4 ? [] : items.filter((i) => {
    const a = normalizeExercise(name(i));
    return a.length >= 4 && (a.includes(b) || b.includes(a));
  });
}

export function exerciseContext(exercise: string, logs: WorkoutLog[], progress: ExerciseProgress[]): ExerciseContext {
  let last: ExerciseContext['last'] = null;
  const sorted = [...logs].sort((a, b) => b.performedOn.localeCompare(a.performedOn) || b.id - a.id);
  for (const log of sorted) {
    const sets = pick(log.exercises, (e) => e.exerciseName, exercise).flatMap((e) => e.sets);
    if (!sets.length) continue;
    const best = sets.reduce((m, s) => (s.weightKg > m.weightKg || (s.weightKg === m.weightKg && (s.reps ?? 0) > (m.reps ?? 0)) ? s : m));
    last = { weightKg: best.weightKg, reps: best.reps, rir: best.rir ?? null, date: log.performedOn };
    break;
  }
  const points = pick(progress, (p) => p.exerciseName, exercise).flatMap((p) => p.points);
  const rms = points.map((p) => p.estimatedOneRepMaxKg).filter((v): v is number => v != null);
  return { last, oneRepMaxKg: rms.length ? Math.max(...rms) : null };
}

export function kg(value: number): string {
  return `${Number.isInteger(value) ? value : value.toLocaleString('es-ES', { maximumFractionDigits: 1 })} kg`;
}

export function initials(name: string | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function firstName(name: string | null): string {
  return (name ?? '').trim().split(/\s+/)[0] || 'el cliente';
}
