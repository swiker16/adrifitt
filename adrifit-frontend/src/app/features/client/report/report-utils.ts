import { WeeklyReport } from '../../../shared/models/report.model';
import { PhotoPose, ProgressPhoto } from '../../../shared/models/photo.model';

/** Parses a decimal typed by the user ("79,5", "79.5", " 80 "). Returns null when it is not a number. */
export function parseDecimal(value: string | number | null | undefined): number | null {
  if (value == null) return null;
  const text = String(value).trim().replace(',', '.');
  if (!text || !/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/**
 * Weight change of every report vs the previous report of the same client (by date).
 * Works with lists that mix several clients (trainer view). Map key = report id.
 */
export function weightDeltas(reports: WeeklyReport[]): Map<number, number> {
  const byClient = new Map<number, WeeklyReport[]>();
  for (const r of reports) {
    if (!byClient.has(r.clientId)) byClient.set(r.clientId, []);
    byClient.get(r.clientId)!.push(r);
  }
  const out = new Map<number, number>();
  for (const list of byClient.values()) {
    const asc = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    for (let i = 1; i < asc.length; i++) {
      if (asc[i].weight != null && asc[i - 1].weight != null) {
        out.set(asc[i].id, Math.round((asc[i].weight - asc[i - 1].weight) * 10) / 10);
      }
    }
  }
  return out;
}

/**
 * Change of every body measurement vs the previous report of the same client that has it.
 * Map key = report id → (measurement key → cm difference).
 */
export function measureDeltas(reports: WeeklyReport[]): Map<number, Record<string, number>> {
  const byClient = new Map<number, WeeklyReport[]>();
  for (const r of reports) {
    if (!r.measurements?.length) continue;
    if (!byClient.has(r.clientId)) byClient.set(r.clientId, []);
    byClient.get(r.clientId)!.push(r);
  }
  const out = new Map<number, Record<string, number>>();
  for (const list of byClient.values()) {
    const asc = [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    for (let i = 1; i < asc.length; i++) {
      const prev = new Map(asc[i - 1].measurements!.map((m) => [m.key, m.value]));
      const d: Record<string, number> = {};
      for (const m of asc[i].measurements!) {
        const p = prev.get(m.key);
        if (p != null) d[m.key] = Math.round((m.value - p) * 10) / 10;
      }
      out.set(asc[i].id, d);
    }
  }
  return out;
}

/** True when an old report carries any of the legacy metrics (waist, fat, energy, adherence). */
export function hasLegacyMetrics(r: WeeklyReport): boolean {
  return r.waist != null || r.bodyFat != null || r.energyLevel != null || r.dietAdherence != null || r.trainingAdherence != null;
}

// ── Check-in wizard: the photo of each pose ──────────────────────────────────

/** The five photos every check-in needs (Libre goes as OTHER) and the optional extras. */
export type RequiredSlot = 'FRONT' | 'SIDE_RIGHT' | 'SIDE_LEFT' | 'BACK' | 'FREE';
export type PhotoSlot = RequiredSlot | 'EXTRA';

export const REQUIRED_SLOTS: readonly RequiredSlot[] = ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'FREE'];

export const SLOT_LABEL: Record<PhotoSlot, string> = {
  FRONT: 'Frontal',
  SIDE_RIGHT: 'Perfil derecho',
  SIDE_LEFT: 'Perfil izquierdo',
  BACK: 'Espalda',
  FREE: 'Libre',
  EXTRA: 'Extra',
};

/** Name on the small tiles of the check-in (five in a row on a phone). */
export const SLOT_SHORT: Record<PhotoSlot, string> = {
  FRONT: 'Frontal',
  SIDE_RIGHT: 'Perfil dcho.',
  SIDE_LEFT: 'Perfil izq.',
  BACK: 'Espalda',
  FREE: 'Libre',
  EXTRA: 'Extra',
};

/** Pose sent to the server for a slot. */
export function slotPose(slot: PhotoSlot): PhotoPose {
  return slot === 'FREE' || slot === 'EXTRA' ? 'OTHER' : slot;
}

function isSlot(value: unknown): value is PhotoSlot {
  return value === 'EXTRA' || REQUIRED_SLOTS.includes(value as RequiredSlot);
}

/** Photos in the order they are sent: Frontal, perfiles, Espalda, Libre and then the extras. */
export function sendOrder<T extends { slot: PhotoSlot }>(photos: readonly T[]): T[] {
  const rank = (s: PhotoSlot) => (s === 'EXTRA' ? REQUIRED_SLOTS.length : REQUIRED_SLOTS.indexOf(s));
  return photos.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p.slot) - rank(b.p.slot) || a.i - b.i).map((x) => x.p);
}

/**
 * Slot of each photo recovered from a draft. The saved slots when they match the photos (one photo
 * per pose); otherwise (older drafts kept no poses) by order: the four poses and then extras.
 */
export function restoreSlots(count: number, saved: unknown, maxExtras: number): PhotoSlot[] {
  if (Array.isArray(saved) && saved.length === count && saved.every(isSlot)) {
    const required = saved.filter((s) => s !== 'EXTRA');
    const extras = saved.length - required.length;
    if (new Set(required).size === required.length && extras <= maxExtras) return saved;
  }
  return Array.from({ length: count }, (_, i) => (i < REQUIRED_SLOTS.length ? REQUIRED_SLOTS[i] : 'EXTRA'));
}

/**
 * Where photos picked together from the gallery go: the chosen pose if it is empty, then the other
 * empty poses in order and then extras while there is room.
 */
export function fillTargets(taken: ReadonlySet<PhotoSlot>, extras: number, first: RequiredSlot | null, maxExtras: number): PhotoSlot[] {
  const out: PhotoSlot[] = [];
  if (first && !taken.has(first)) out.push(first);
  for (const s of REQUIRED_SLOTS) if (!taken.has(s) && s !== first) out.push(s);
  for (let i = extras; i < maxExtras; i++) out.push('EXTRA');
  return out;
}

/** Photo of the last check-in for a pose, to repeat it the same way. */
export interface PreviousPhoto {
  photo: ProgressPhoto;
  /** When the check-in was sent. */
  at: string;
}

/**
 * The newest photo of each pose in the history (reports newest first). Libre is the first OTHER photo
 * of the newest check-in sent with poses (older ones, all OTHER, don't say which photo was which).
 */
export function previousPhotos(history: readonly WeeklyReport[]): Partial<Record<RequiredSlot, PreviousPhoto>> {
  const out: Partial<Record<RequiredSlot, PreviousPhoto>> = {};
  for (const r of history) {
    const photos = r.photos ?? [];
    for (const pose of ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK'] as const) {
      // The single profile of before is the reference for the right one.
      const p = out[pose] ? null : photos.find((x) => x.pose === pose || (pose === 'SIDE_RIGHT' && x.pose === 'SIDE'));
      if (p) out[pose] = { photo: p, at: r.createdAt };
    }
    if (!out.FREE && photos.some((x) => x.pose !== 'OTHER')) {
      const free = photos.find((x) => x.pose === 'OTHER');
      if (free) out.FREE = { photo: free, at: r.createdAt };
    }
    if (out.FRONT && out.SIDE_RIGHT && out.SIDE_LEFT && out.BACK && out.FREE) break;
  }
  return out;
}
