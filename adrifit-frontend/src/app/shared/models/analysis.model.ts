export type AnalysisStatus = 'UPLOADED' | 'REVIEWED';

export interface ClientAnalysis {
  id: number;
  clientId: number;
  clientName?: string | null;
  /** Trainer only: the client's active plan (missing when there is none). */
  clientPlanName?: string | null;
  title: string;
  analysisDate: string;
  clientComment?: string;
  /** Trainer only (never in the client's responses). */
  trainerInternalNote?: string;
  /** What the trainer tells the client on reviewing it (both see it). */
  trainerComment?: string | null;
  uploadedAt: string;
  reviewedAt?: string;
  status: AnalysisStatus;
  originalFileName: string;
  contentType: string;
  fileSize: number;
  /** Sent as photos of the paper sheets (joined into one PDF on the server): how many. Null for a PDF. */
  photoCount?: number | null;
  downloadUrl: string;
  viewUrl: string;
}

export interface UploadAnalysisRequest {
  title: string;
  analysisDate: string;
  clientComment?: string;
}

export interface ReviewAnalysisRequest {
  trainerInternalNote?: string;
  /** Seen by the client. Left out = keep it; empty = remove it. */
  trainerComment?: string;
}

/** Trainer: the internal note on its own, without marking the analysis as reviewed (empty = no note). */
export interface AnalysisNoteRequest {
  trainerInternalNote: string;
}
