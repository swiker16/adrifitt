export type ReportStatus = 'PENDING' | 'REVIEWED';

export interface WeeklyReport {
  id: number;
  clientId: number;
  clientFirstName?: string;
  clientLastName?: string;
  weight: number;
  waist?: number;
  bodyFat?: number;
  energyLevel?: number;
  dietAdherence?: number;
  trainingAdherence?: number;
  comments?: string;
  coachFeedback?: string;
  status: ReportStatus;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
  /** 5-7 photos sent with the check-in (4-6 in older ones). */
  photos: import('./photo.model').ProgressPhoto[];
  /** Body circumferences (cm) of plans with measurements. */
  measurements?: MeasureValue[];
}

export interface MeasureValue { key: string; label: string; value: number; }

/** What the client's check-in asks for (measurements only in plans that include them). */
export interface ReportForm {
  measurementsRequired: boolean;
  instructions: string | null;
  measurements: { key: string; label: string; howTo: string | null }[];
}

/** Frontal, perfil derecho, perfil izquierdo, espalda y libre; up to two more. */
export const REPORT_MIN_PHOTOS = 5;
export const REPORT_MAX_PHOTOS = 7;

export interface CreateWeeklyReportRequest {
  weight: number;
  waist?: number;
  bodyFat?: number;
  energyLevel?: number;
  dietAdherence?: number;
  trainingAdherence?: number;
  comments?: string;
}

/** Optional data of the client's check-in besides weight, comment, photos and measurements. */
export interface CheckInExtras {
  /** Pose of each photo, in the same order as the files (missing = OTHER). */
  poses?: import('./photo.model').PhotoPose[];
  /** 1-10. */
  energyLevel?: number | null;
  /** 0-100 %. */
  dietAdherence?: number | null;
  /** 0-100 %. */
  trainingAdherence?: number | null;
}

export interface CoachFeedbackRequest {
  coachFeedback: string;
}
