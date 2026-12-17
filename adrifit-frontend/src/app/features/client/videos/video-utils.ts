import { TechniqueVideo } from '../../../shared/models/video.model';
import { DemoVideoRef, WorkoutExercise } from '../../../shared/models/workout.model';

/** An exercise of the routine with the trainer's demonstration video. */
export interface RoutineDemo {
  exerciseName: string;
  muscleGroup: string | null;
  video: DemoVideoRef;
}

/** Demonstrations of the routine, in routine order, once per exercise (the same exercise can be on several days). */
export function routineDemos(
  exercises: Pick<WorkoutExercise, 'exerciseName' | 'muscleGroup' | 'demoVideo' | 'dayNumber' | 'orderIndex'>[],
): RoutineDemo[] {
  const seen = new Set<string>();
  const out: RoutineDemo[] = [];
  const ordered = [...exercises].sort((a, b) => (a.dayNumber ?? 0) - (b.dayNumber ?? 0) || a.orderIndex - b.orderIndex);
  for (const e of ordered) {
    const key = e.exerciseName.trim().toLowerCase();
    if (!e.demoVideo || seen.has(key)) continue;
    seen.add(key);
    out.push({ exerciseName: e.exerciseName, muscleGroup: e.muscleGroup ?? null, video: e.demoVideo });
  }
  return out;
}

export type VideoFilter = 'ALL' | 'MINE' | 'TRAINER';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];

export function matchesFilter(v: TechniqueVideo, f: VideoFilter): boolean {
  return f === 'ALL' || (f === 'MINE' ? v.source === 'CLIENT' : v.source === 'TRAINER');
}

/** Status pill of a video: an example of the trainer, a correction already given or still pending. */
export function videoStatus(v: TechniqueVideo): 'TRAINER' | 'REVIEWED' | 'PENDING' {
  if (v.source === 'TRAINER') return 'TRAINER';
  return v.reviewedAt ? 'REVIEWED' : 'PENDING';
}

/** "0:38" (null when the length is unknown). */
export function duration(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** "hoy", "ayer", "3 oct" or "3 oct 2025" (another year). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "Ayer · 19:42" (the highlighted video). */
export function whenLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${capitalize(dayLabel(iso, now))} · ${time}`;
}

/** Second line of a row: "Ejemplo de Adri · 0:52" or "Enviado hoy · 0:41". */
export function rowMeta(v: TechniqueVideo, now: Date = new Date()): string {
  const first = v.source === 'TRAINER' ? 'Ejemplo de Adri' : `Enviado ${dayLabel(v.createdAt, now)}`;
  const d = duration(v.durationSeconds);
  return d ? `${first} · ${d}` : first;
}

/**
 * Summary over the title: what is new first ("1 corrección nueva · 1 vídeo nuevo de Adri"), then what is
 * waiting for a correction, then how many videos there are.
 */
export function summary(videos: TechniqueVideo[]): string {
  const corrections = videos.filter((v) => v.unseen && v.source === 'CLIENT').length;
  const examples = videos.filter((v) => v.unseen && v.source === 'TRAINER').length;
  const parts: string[] = [];
  if (corrections) parts.push(corrections === 1 ? '1 corrección nueva' : `${corrections} correcciones nuevas`);
  if (examples) parts.push(examples === 1 ? '1 vídeo nuevo de Adri' : `${examples} vídeos nuevos de Adri`);
  if (parts.length) return parts.join(' · ');
  const pending = videos.filter((v) => videoStatus(v) === 'PENDING').length;
  if (pending) return pending === 1 ? '1 pendiente de corregir' : `${pending} pendientes de corregir`;
  if (videos.length) return videos.length === 1 ? '1 vídeo' : `${videos.length} vídeos`;
  return 'Vídeos de técnica';
}

function mb(bytes: number, decimals: boolean): string {
  const v = bytes / 1024 / 1024;
  return decimals ? v.toFixed(1).replace('.', ',') : String(Math.round(v));
}

/** "82 de 128 MB" (with one decimal for small videos: "3,4 de 8,2 MB"). */
export function uploadedLabel(loaded: number, total: number): string {
  const decimals = total < 10 * 1024 * 1024;
  return `${mb(Math.min(loaded, total), decimals)} de ${mb(total, decimals)} MB`;
}
