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
