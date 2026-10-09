/** SIDE: the single "Perfil" of before the right and left profiles (old photos). */
export type PhotoPose = 'FRONT' | 'SIDE_RIGHT' | 'SIDE_LEFT' | 'BACK' | 'OTHER' | 'SIDE';

/** Order of the poses (the order a check-in sends them in); SIDE only shows on old photos. */
export const POSE_ORDER: readonly PhotoPose[] = ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'SIDE', 'BACK', 'OTHER'];
/** Poses a client can pick today. */
export const POSE_CHOICES: readonly PhotoPose[] = ['FRONT', 'SIDE_RIGHT', 'SIDE_LEFT', 'BACK', 'OTHER'];

/** Same pose for comparing: the old single profile goes with the right one. */
export function samePose(a: PhotoPose, b: PhotoPose): boolean {
  const n = (p: PhotoPose) => (p === 'SIDE' ? 'SIDE_RIGHT' : p);
  return n(a) === n(b);
}

export interface ProgressPhoto {
  id: number;
  clientId: number;
  /** Check-in report the photo was sent with (null = uploaded from the gallery). */
  reportId: number | null;
  takenOn: string;
  pose: PhotoPose;
  notes: string | null;
  trainerComment: string | null;
  contentType: string;
  fileSize: number;
  uploadedAt: string;
  /** API path (e.g. /api/photos/3/content); needs the auth header → use <app-secure-img>. */
  contentUrl: string;
}

export const POSE_LABEL: Record<PhotoPose, string> = {
  FRONT: 'Frontal',
  SIDE_RIGHT: 'Perfil derecho',
  SIDE_LEFT: 'Perfil izquierdo',
  BACK: 'Espalda',
  OTHER: 'Libre',
  SIDE: 'Perfil',
};
