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
  trainerInternalNote?: string;
  uploadedAt: string;
  reviewedAt?: string;
  status: AnalysisStatus;
  originalFileName: string;
  contentType: string;
  fileSize: number;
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
}

/** Trainer: the internal note on its own, without marking the analysis as reviewed (empty = no note). */
export interface AnalysisNoteRequest {
  trainerInternalNote: string;
}
