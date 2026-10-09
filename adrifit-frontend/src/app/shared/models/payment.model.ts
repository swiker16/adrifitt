import { BillingPeriod } from './plan.model';

export type PaymentStatus = 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED';
export type PaymentMethod = 'CARD' | 'BIZUM' | 'CASH' | 'TRANSFER';

export interface Payment {
  id: number;
  clientId: number;
  clientName: string | null;
  subscriptionId: number | null;
  concept: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  method: PaymentMethod | null;
  dueDate: string;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  providerReference: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  bizumPhone: string | null;
  failedAttempts: number;
  lastFailureReason: string | null;
  trainerNotes: string | null;
  overdue: boolean;
  createdAt: string;
  /** The client said it made the bank transfer (pending until the trainer confirms it). */
  transferNotifiedAt: string | null;
  /** Last failed online attempt (card / Bizum): see failedAttempts and lastFailureReason. */
  lastAttemptAt?: string | null;
  /** Plan of the subscription behind a renewal charge (null for a charge created by hand). */
  planName?: string | null;
  billingPeriod?: BillingPeriod | null;
  /** Latest reminder the client got about this charge (pending charges only). */
  lastReminderAt?: string | null;
  lastReminderAutomatic?: boolean | null;
  /** The trainer already reminded it today: "Recordar" waits until tomorrow. */
  remindedToday?: boolean;
}

/** A reminder the client got about a charge (history of the charge). */
export interface PaymentReminder {
  id: number;
  sentAt: string;
  automatic: boolean;
  /** PUSH_EMAIL: push notification and the e-mail (reminders sent by the trainer). */
  channel: 'PUSH' | 'PUSH_EMAIL';
  title: string;
}

/** "Recordar a los N": reminded now, and the ones left out with the reason. */
export interface RemindResult {
  reminded: Payment[];
  skipped: { id: number; reason: string }[];
}

/** Last run of the daily job (renewals). All null but scheduledTime before the first one. */
export interface DailyJobLastRun {
  startedAt: string | null;
  finishedAt: string | null;
  manual: boolean | null;
  /** Renewal charges it created in the trainer's space. */
  chargesCreated: number | null;
  errors: number | null;
  /** "6:00" when the job runs every day at a fixed time. */
  scheduledTime: string | null;
}

/** Trainer's account where clients pay by transfer. `example` until the trainer sets a real one. */
export interface BankDetails {
  holder: string;
  iban: string;
  bankName: string | null;
  example: boolean;
}

/**
 * How clients can pay from the app. Without a real gateway (production default) only `TRANSFER`:
 * Tarjeta and Bizum must be shown only when they are listed here (otherwise the server refuses them).
 */
export interface PaymentMethods {
  gatewayMode: string;
  methods: PaymentMethod[];
}

export interface PaymentSummary {
  pendingCount: number;
  pendingAmount: number;
  overdueCount: number;
  overdueAmount: number;
  paidThisMonthCount: number;
  paidThisMonthAmount: number;
  gatewayMode: string;
  /** Pending charges whose transfer the client already announced. */
  transferNotifiedCount: number;
  transferNotifiedAmount: number;
  /** Days since the due date of the oldest overdue charge (0 without overdue charges). */
  oldestOverdueDays: number;
}

export interface CreatePaymentRequest {
  clientId: number;
  amount: number;
  concept: string;
  dueDate?: string;
}

export interface CardPaymentRequest {
  cardNumber: string;
  expMonth: number;
  expYear: number;
  cvc: string;
  holderName: string;
}

export interface BizumPaymentRequest {
  phone: string;
}

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  PENDING: 'Pendiente',
  PAID: 'Pagado',
  REFUNDED: 'Devuelto',
  CANCELLED: 'Anulado',
};

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  CARD: 'Tarjeta',
  BIZUM: 'Bizum',
  CASH: 'Efectivo',
  TRANSFER: 'Transferencia',
};
