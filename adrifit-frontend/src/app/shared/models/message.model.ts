export type SenderRole = 'TRAINER' | 'CLIENT';

export interface ChatMessage {
  id: number;
  clientId: number;
  senderRole: SenderRole;
  content: string;
  createdAt: string;
  readAt: string | null;
}

export interface MyConversation {
  enabled: boolean;
  planName: string | null;
  messages: ChatMessage[];
  /** The trainer has the app open right now. */
  trainerOnline?: boolean;
  /** When the trainer was last connected (null: unknown). */
  trainerLastSeenAt?: string | null;
}

export interface ConversationSummary {
  clientId: number;
  clientName: string;
  photoBase64: string | null;
  planName: string | null;
  messagingEnabled: boolean;
  prioritySupport: boolean;
  lastMessage: string | null;
  lastMessageFrom: SenderRole | null;
  lastMessageAt: string | null;
  unreadCount: number;
  /** The client has the app open right now. */
  online?: boolean;
  lastSeenAt?: string | null;
}

export interface Conversation {
  clientId: number;
  clientName: string;
  messagingEnabled: boolean;
  planName: string | null;
  messages: ChatMessage[];
  clientOnline?: boolean;
  clientLastSeenAt?: string | null;
}

// ── Real time (GET /api/messages/stream, see MessageStreamService) ─────────

export interface StreamTicket {
  ticket: string;
  expiresAt: string;
}

/** First event of each connection. */
export interface StreamReady {
  /** For a client: his trainer is connected. */
  trainerOnline: boolean;
  /** For the trainer: his clients connected right now. */
  onlineClientIds: number[];
}

/** `by` read every message the other side had sent in that conversation. */
export interface StreamRead {
  clientId: number;
  by: SenderRole;
  readAt: string;
}

/** `role` is writing in the conversation of `clientId` (typing=false: stopped). */
export interface StreamTyping {
  clientId: number;
  role: SenderRole;
  typing: boolean;
}

/** The trainer (role TRAINER, no clientId) or a client connected or left. */
export interface StreamPresence {
  role: SenderRole;
  clientId: number | null;
  online: boolean;
  lastSeenAt: string | null;
}

// ── Side panel of the trainer's chat (GET /api/messages/clients/{id}/context) ──

export interface ChatContextReport {
  id: number;
  createdAt: string;
  weight: number | null;
  /** Against the check-in before (null when it is the first). */
  weightChange: number | null;
  comments: string | null;
  status: 'PENDING' | 'REVIEWED';
}

export interface ChatContext {
  clientId: number;
  planName: string | null;
  /** Amount of each billing period. */
  price: number | null;
  billingPeriod: 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUAL' | 'ANNUAL' | null;
  subscriptionStatus: 'ACTIVE' | 'PAUSED' | 'CANCELLED' | null;
  lastWorkoutOn: string | null;
  lastWorkoutName: string | null;
  /** % of weeks with a check-in over the last 8 (null: no week to count yet). */
  adherencePercent: number | null;
  adherenceWeeks: number;
  reportedWeeks: number;
  nextReviewDate: string | null;
  reviewState: 'OVERDUE' | 'DUE_SOON' | 'UPCOMING' | null;
  lastReport: ChatContextReport | null;
  workoutId: number | null;
  workoutName: string | null;
  dietId: number | null;
  dietName: string | null;
  /** The trainer's private note about the client. */
  notes: string | null;
}
