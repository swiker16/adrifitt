import { PhotoPose } from './photo.model';
import { BillingPeriod } from './plan.model';

export type LeadStatus = 'NEW' | 'QUESTIONNAIRE_SENT' | 'QUESTIONNAIRE_COMPLETED' | 'ACCEPTED' | 'REJECTED';

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  NEW: 'Nueva',
  QUESTIONNAIRE_SENT: 'Cuestionario enviado',
  QUESTIONNAIRE_COMPLETED: 'Por revisar',
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
};

export interface ContactRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  objective: string;
  planId?: number | null;
  consent: boolean;
  sex: Sex | null;
  /** Honeypot: must stay empty. */
  website?: string;
}

export type Sex = 'MUJER' | 'HOMBRE' | 'OTRO';
export const SEX_LABEL: Record<Sex, string> = { MUJER: 'Mujer', HOMBRE: 'Hombre', OTRO: 'Otro / prefiero no decirlo' };

/** The three original questionnaires, or one the trainer created ("C_…"). */
export type QuestionnaireTemplateId = 'BASICO' | 'PREMIUM_MUJER' | 'PREMIUM_HOMBRE' | (string & {});
export const QUESTIONNAIRE_TEMPLATE_LABEL: Record<string, string> = {
  BASICO: 'Básico (T.A)',
  PREMIUM_MUJER: 'Premium · mujer',
  PREMIUM_HOMBRE: 'Premium · hombre',
};

/** Name of a questionnaire in lists: the short label of the originals, the title of the trainer's own ones. */
export function questionnaireLabel(id: string | null | undefined, all: { template: { id: string; title: string } }[] = []): string {
  if (!id) return '';
  return QUESTIONNAIRE_TEMPLATE_LABEL[id] ?? all.find((a) => a.template.id === id)?.template.title ?? 'Cuestionario propio';
}

/** One body circumference (cm) and how to take it. */
export interface BodyMeasure { key: string; label: string; howTo: string | null; }

export interface TemplateQuestion {
  id: string;
  label: string;
  hint: string | null;
  type: 'TEXT' | 'TEXTAREA' | 'SCALE';
  health: boolean;
  goal: boolean;
}

export interface TemplateSection { title: string; hint: string | null; questions: TemplateQuestion[]; }

/** The trainer's questionnaire (Básico, Premium mujer, Premium hombre). */
export interface QuestionnaireTemplate {
  id: QuestionnaireTemplateId;
  title: string;
  subtitle: string;
  /** Fixed sex of the questionnaire (null = asked). */
  sex: Sex | null;
  sections: TemplateSection[];
  measurements: BodyMeasure[];
  measurementsHint: string | null;
  photos: boolean;
  photosHint: string | null;
  closing: string | null;
}

/** A questionnaire in the trainer's editor. */
export interface QuestionnaireTemplateAdmin {
  template: QuestionnaireTemplate;
  /** The trainer has edited it (false = the original one). */
  customized: boolean;
  /** One of the three originals (false = created by the trainer: it can be deleted). */
  builtIn: boolean;
  /** Body zones this questionnaire can ask for (by its sex). */
  availableMeasurements: BodyMeasure[];
}

/** Edited questionnaire sent by the trainer (question id empty = new question). */
export interface QuestionnaireTemplateRequest {
  title: string;
  subtitle: string | null;
  sections: TemplateSection[];
  measurements: string[];
  measurementsHint: string | null;
  photos: boolean;
  photosHint: string | null;
  closing: string | null;
}

/** Answers sent by the prospective client. */
export interface Questionnaire {
  birthDate: string;
  sex?: Sex | null;
  heightCm: number;
  weightKg: number;
  answers: Record<string, string>;
  measurements: Record<string, number>;
  planId?: number | null;
  billingPeriod?: BillingPeriod | null;
  healthConsent: boolean;
}

/** Answered questionnaire as the trainer reads it. */
export interface QuestionnaireView {
  template: string;
  title: string;
  healthFlag: boolean;
  personal: QvItem[];
  sections: { title: string; items: QvItem[] }[];
  measurements: QvItem[];
  /** `pose`: slot it was sent in (Frente, Perfil, Espalda, Otra); null for photos sent before the slots. */
  photos: { id: number; url: string; pose: PhotoPose | null }[];
  planId: number | null;
  planName: string | null;
  billingPeriod: BillingPeriod | null;
}
export interface QvItem { label: string; value: string; health: boolean; }

export interface LeadSummary {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  objective: string;
  preferredPlanId: number | null;
  preferredPlanName: string | null;
  status: LeadStatus;
  createdAt: string;
  questionnaireSentAt: string | null;
  questionnaireCompletedAt: string | null;
  decidedAt: string | null;
  clientId: number | null;
  healthFlag: boolean;
  /** Until when the questionnaire link works (null if none was sent). */
  questionnaireExpiresAt: string | null;
  /** Waiting for the questionnaire but the link has expired. */
  questionnaireExpired: boolean;
}

export interface LeadDetail {
  lead: LeadSummary;
  questionnaire: QuestionnaireView | null;
  sex: Sex | null;
  questionnaireTemplate: QuestionnaireTemplateId | null;
  suggestedTemplate: QuestionnaireTemplateId;
  questionnaireExpired: boolean;
  questionnaireExpiresAt: string | null;
  trainerNote: string | null;
  decisionMessage: string | null;
  activationPending: boolean;
}

export interface LeadCounts {
  newRequests: number;
  questionnaireSent: number;
  toReview: number;
  accepted: number;
  rejected: number;
}

export interface ApproveLeadRequest {
  planId: number;
  billingPeriod: BillingPeriod;
  customPrice?: number | null;
  customPriceNote?: string | null;
  message?: string | null;
}

export interface QuestionnaireInfo {
  firstName: string | null;
  state: 'OPEN' | 'EXPIRED' | 'COMPLETED' | 'CLOSED';
  expiresAt: string | null;
  preferredPlanId: number | null;
  lastName: string | null;
  template: QuestionnaireTemplate | null;
  /** Someone who is already a client: no plan to choose at the end. */
  forClient: boolean;
}

/** Initial questionnaire of a client, for their file. */
export interface ClientQuestionnaireStatus {
  state: 'NONE' | 'SENT' | 'EXPIRED' | 'COMPLETED';
  template: QuestionnaireTemplateId | null;
  sentAt: string | null;
  expiresAt: string | null;
  completedAt: string | null;
  healthFlag: boolean;
}

export interface ActivationInfo {
  firstName: string;
  username: string;
  email: string;
  /** Plan of the active subscription ("Tu entrenador · plan Premium"). */
  planName: string | null;
  /** For "¡Bienvenida!" / "¡Bienvenido!" (null or OTRO: "¡Bienvenido/a!"). */
  sex: Sex | null;
  /** What the trainer wrote when accepting the request (null: a fixed text). */
  welcomeMessage: string | null;
}
