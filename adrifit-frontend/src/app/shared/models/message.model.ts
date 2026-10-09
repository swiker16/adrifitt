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
