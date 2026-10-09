import { POSE_LABEL, PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';

/** Order of the poses inside a day (the order a check-in sends them in). */
export const POSE_ORDER: readonly PhotoPose[] = ['FRONT', 'SIDE', 'BACK', 'OTHER'];

/** Two photos side by side in the comparator: the older one on the left. */
export interface PhotoPair {
  before: ProgressPhoto;
  after: ProgressPhoto;
}

/** Oldest first; same day by upload order. */
function byDate(a: ProgressPhoto, b: ProgressPhoto): number {
  return a.takenOn.localeCompare(b.takenOn) || a.id - b.id;
}

/** First and last photo of a list (null with fewer than two). */
function firstAndLast(list: ProgressPhoto[]): PhotoPair | null {
  if (list.length < 2) return null;
  const sorted = [...list].sort(byDate);
  return { before: sorted[0], after: sorted[sorted.length - 1] };
}

/** First and last photo of one pose (null when that pose has fewer than two). */
export function pairForPose(photos: readonly ProgressPhoto[], pose: PhotoPose): PhotoPair | null {
  return firstAndLast(photos.filter((p) => p.pose === pose));
}

/**
 * What the comparator shows by default: the first and the last photo of the same pose, Frontal first
 * (then Perfil, Espalda and the rest). With no pose taken twice, the first and the last photo of all.
 */
export function defaultPair(photos: readonly ProgressPhoto[]): PhotoPair | null {
  for (const pose of POSE_ORDER) {
    const pair = pairForPose(photos, pose);
    if (pair) return pair;
  }
  return firstAndLast([...photos]);
}

/** Check-ins sent with poses (Frontal, Perfil...): in older ones every photo is OTHER. */
export function reportsWithPoses(photos: readonly ProgressPhoto[]): Set<number> {
  return new Set(photos.filter((p) => p.reportId != null && p.pose !== 'OTHER').map((p) => p.reportId!));
}

/**
 * Name of the pose on a photo. OTHER is "Libre" in a check-in sent with poses (the fourth photo the
 * check-in asks for) and "Otra" in the gallery and in older check-ins (no pose was saved then).
 */
export function poseName(p: ProgressPhoto, withPoses: ReadonlySet<number>): string {
  if (p.pose !== 'OTHER') return POSE_LABEL[p.pose];
  return p.reportId != null && withPoses.has(p.reportId) ? 'Libre' : POSE_LABEL.OTHER;
}

/** Photos of one day, newest day first; inside a day in pose order (Frontal, Perfil, Espalda, Libre). */
export function groupByDay(photos: readonly ProgressPhoto[]): { date: string; photos: ProgressPhoto[] }[] {
  const map = new Map<string, ProgressPhoto[]>();
  for (const p of photos) {
    const day = map.get(p.takenOn);
    if (day) day.push(p);
    else map.set(p.takenOn, [p]);
  }
  const rank = (p: ProgressPhoto) => POSE_ORDER.indexOf(p.pose);
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({ date, photos: list.sort((a, b) => rank(a) - rank(b) || a.id - b.id) }));
}

/**
 * Weight change between the two photos of the comparator (kg, one decimal), only when both come from
 * check-ins (the gallery photos have no weight) and from different ones.
 */
export function weightChange(pair: PhotoPair, weights: ReadonlyMap<number, number>): number | null {
  const b = pair.before.reportId;
  const a = pair.after.reportId;
  if (b == null || a == null || a === b) return null;
  const wb = weights.get(b);
  const wa = weights.get(a);
  if (wb == null || wa == null) return null;
  return Math.round((wa - wb) * 10) / 10;
}

/** Thumbnails of a day: all of them, or 3 and a "+N" tile when there are more than 4. */
export function visibleThumbs<T>(photos: readonly T[], expanded: boolean): { shown: readonly T[]; more: number } {
  if (expanded || photos.length <= 4) return { shown: photos, more: 0 };
  return { shown: photos.slice(0, 3), more: photos.length - 3 };
}
