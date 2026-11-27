export type Role = 'TRAINER' | 'CLIENT';

export interface LoginRequest {
  username: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  userId: number;
  username: string;
  role: Role;
  mustChangePassword: boolean;
  /** Test account (test space): only sees test clients. */
  sandbox?: boolean;
}

export interface MeResponse {
  userId: number;
  username: string;
  email: string;
  role: Role;
  mustChangePassword: boolean;
  clientId: number | null;
  firstName: string | null;
  lastName: string | null;
  /** Registered passkeys of the user (0 → offer to create one). */
  passkeys: number;
  /** GDPR: false for a client who hasn't accepted the current privacy policy. */
  privacyAccepted?: boolean;
  /** GDPR: when the client asked to delete his data (null = never). */
  deletionRequestedAt?: string | null;
}

/** GET /api/public/password-reset/{token}: who the link is for and when it stops working. */
export interface PasswordResetInfo {
  firstName: string;
  username: string;
  /** ISO-8601 instant (one hour after the link was asked for). */
  expiresAt: string | null;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}
