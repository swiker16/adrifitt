import { DemoVideoRef } from '../models/workout.model';
import { TechniqueVideo } from '../models/video.model';

/**
 * One video to watch while training an exercise: the demonstration of the routine (exercise library), a video
 * the trainer sent to the client, or one the client sent (with the correction when there is one).
 */
export interface TechniqueClip {
  /** "demo:5" / "tv:12": unique in the viewer. */
  key: string;
  kind: 'DEMO' | 'TRAINER' | 'MINE';
  id: number;
  /** Which endpoint streams it. */
  source: 'exercise' | 'technique';
  durationSeconds: number | null;
  note: string | null;
  feedback: string | null;
  /** Sent by the client and not corrected yet. */
  pending: boolean;
  /** The trainer's video or correction is new for the client. */
  unseen: boolean;
  createdAt: string | null;
}

/** Same exercise in the routine and in a video, whatever the case, spaces or accents ("Press  banca" = "press banca"). */
export function exerciseKey(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function newestFirst(a: TechniqueVideo, b: TechniqueVideo): number {
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
}

/**
 * The videos of one exercise in the order they are watched: the demonstration first, then what the trainer
 * sent, then the client's own videos (newest first in each group).
 */
export function techniqueClips(exercise: string, demo: DemoVideoRef | null | undefined, videos: TechniqueVideo[]): TechniqueClip[] {
  const key = exerciseKey(exercise);
  const mine = videos.filter((v) => exerciseKey(v.exerciseName) === key);
  const out: TechniqueClip[] = [];
  if (demo) {
    out.push({
      key: `demo:${demo.id}`, kind: 'DEMO', id: demo.id, source: 'exercise', durationSeconds: demo.durationSeconds ?? null,
      note: null, feedback: null, pending: false, unseen: false, createdAt: null,
    });
  }
  const clip = (v: TechniqueVideo): TechniqueClip => ({
    key: `tv:${v.id}`, kind: v.source === 'TRAINER' ? 'TRAINER' : 'MINE', id: v.id, source: 'technique',
    durationSeconds: v.durationSeconds, note: v.note, feedback: v.feedback?.trim() || null,
    pending: v.source === 'CLIENT' && !v.reviewedAt, unseen: v.unseen, createdAt: v.createdAt,
  });
  out.push(...mine.filter((v) => v.source === 'TRAINER').sort(newestFirst).map(clip));
  out.push(...mine.filter((v) => v.source === 'CLIENT').sort(newestFirst).map(clip));
  return out;
}

/** Where the viewer starts: something new (a correction or a video of the trainer) or the first video. */
export function startIndex(clips: TechniqueClip[]): number {
  const i = clips.findIndex((c) => c.unseen);
  return i < 0 ? 0 : i;
}

/**
 * «Comparar»: the trainer's reference (demonstration or a video of the trainer) next to one of the client's
 * videos (the one on screen, or the newest). Null when one of the two is missing.
 */
export function comparePair(clips: TechniqueClip[], current: TechniqueClip | null): { ref: TechniqueClip; mine: TechniqueClip } | null {
  const ref = current && current.kind !== 'MINE' ? current : clips.find((c) => c.kind !== 'MINE');
  const mine = current?.kind === 'MINE' ? current : clips.find((c) => c.kind === 'MINE');
  return ref && mine ? { ref, mine } : null;
}
