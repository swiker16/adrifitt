export type EmailType =
  | 'WELCOME'
  | 'PASSWORD_RESET'
  | 'PAYMENT_DUE'
  | 'PAYMENT_RECEIPT'
  | 'SUBSCRIPTION'
  | 'REPORT_FEEDBACK'
  | 'REVIEW_REMINDER'
  | 'CUSTOM'
  | 'LEAD_RECEIVED'
  | 'LEAD_NOTIFICATION'
  | 'QUESTIONNAIRE_INVITE'
  | 'LEAD_REJECTED'
  | 'ACCOUNT_ACTIVATION';
export type EmailStatus = 'QUEUED' | 'TEST_CAPTURED' | 'SENT' | 'FAILED';

export interface EmailMessage {
  id: number;
  clientId: number | null;
  toAddress: string;
  toName: string | null;
  subject: string;
  htmlBody: string;
  type: EmailType;
  status: EmailStatus;
  mode: string;
  errorMessage: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface SendEmailRequest {
  clientIds: number[];
  allActiveClients: boolean;
  subject: string;
  body: string;
}

export const EMAIL_TYPE_LABEL: Record<EmailType, string> = {
  WELCOME: 'Bienvenida',
  PASSWORD_RESET: 'Contraseña',
  PAYMENT_DUE: 'Pago pendiente',
  PAYMENT_RECEIPT: 'Recibo',
  SUBSCRIPTION: 'Suscripción',
  REPORT_FEEDBACK: 'Feedback',
  REVIEW_REMINDER: 'Recordatorio',
  CUSTOM: 'Personalizado',
  LEAD_RECEIVED: 'Solicitud',
  LEAD_NOTIFICATION: 'Aviso solicitud',
  QUESTIONNAIRE_INVITE: 'Cuestionario',
  LEAD_REJECTED: 'Solicitud rechazada',
  ACCOUNT_ACTIVATION: 'Activación',
};

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  QUEUED: 'En cola',
  TEST_CAPTURED: 'Guardado (sin enviar)',
  SENT: 'Enviado',
  FAILED: 'Error',
};

/** POST /api/emails/preview: the custom e-mail as one client would get it (variables replaced, AdriFitt template). */
export interface EmailPreview {
  clientId: number;
  toAddress: string | null;
  toName: string | null;
  subject: string;
  htmlBody: string;
}

/** Variables a custom e-mail can use; the server replaces them for each client. */
export const EMAIL_VARIABLES = [
  { token: '{nombre}', label: '{nombre}', hint: 'Nombre del cliente' },
  { token: '{plan}', label: '{plan}', hint: 'Su plan actual' },
  { token: '{enlace}', label: 'enlace a la app', hint: 'Enlace para entrar en AdriFitt' },
] as const;
