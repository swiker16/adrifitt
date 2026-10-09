export interface Client {
  id: number;
  userId: number;
  username?: string;
  email?: string;
  firstName: string;
  lastName: string;
  phone?: string;
  birthDate?: string;
  /** MUJER | HOMBRE | OTRO (which body measurements the check-ins ask for). */
  sex?: 'MUJER' | 'HOMBRE' | 'OTRO' | null;
  objective?: string;
  notes?: string;
  /** Target weight (kg) set by the trainer; null = none. */
  targetWeightKg?: number | null;
  trainerId?: number;
  photoBase64?: string;
  createdAt: string;
}

export interface CreateClientRequest {
  firstName: string;
  lastName: string;
  phone: string;
  birthDate: string;
  objective: string;
  email: string;
  planId: number;
  trainerId?: number;
  billingPeriod?: import('./plan.model').BillingPeriod;
  /** Special conditions: price per billing period instead of the plan price. */
  customPrice?: number | null;
  customPriceNote?: string | null;
  notes?: string;
  /** Initial questionnaire emailed to the client (mandatory). */
  questionnaireTemplate: string;
  sex?: import('./lead.model').Sex | null;
}

export interface ClientCreatedResponse {
  client: Client;
  username: string;
  temporaryPassword: string;
}

export interface UpdateClientRequest {
  firstName: string;
  lastName: string;
  phone?: string;
  birthDate?: string;
  objective?: string;
  notes?: string;
  sex?: 'MUJER' | 'HOMBRE' | 'OTRO' | null;
}

/** One row of the trainer's client list (GET /api/clients/overview, mockup 20). */
export interface ClientOverview {
  clientId: number;
  /** Its current subscription; null without one. */
  subscriptionStatus: 'ACTIVE' | 'PAUSED' | null;
  planName: string | null;
  billingPeriod: import('./plan.model').BillingPeriod | null;
  /** What it pays each period (its special price when it has one). */
  price: number | null;
  messagingEnabled: boolean;
  /** Due date of its oldest overdue payment; null when it owes nothing. */
  overdueSince: string | null;
  /** False while it hasn't used its account (activation link or temporary password). */
  accountActivated: boolean;
  lastTrainedOn: string | null;
  /** Days trained in each of the last 4 weeks (7-day blocks ending today), oldest first. */
  weeklyTraining: number[];
  routineDaysPerWeek: number | null;
  routineName: string | null;
  routineEndsOn: string | null;
  /** No active routine, or the active one already ended. */
  withoutRoutine: boolean;
  /** Day after its last routine ended; null when it never had one. */
  withoutRoutineSince: string | null;
  /** Same rules as the "Hoy" panel; null when it is not at risk. */
  risk: import('./dashboard.model').AtRiskClient | null;
  nextReviewDate: string | null;
  reviewState: 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' | null;
  reviewFrequencyDays: number | null;
  pendingReportAt: string | null;
  reportCount: number;
  adherencePct: number | null;
  adherenceDone: number | null;
  adherenceTotal: number | null;
}
