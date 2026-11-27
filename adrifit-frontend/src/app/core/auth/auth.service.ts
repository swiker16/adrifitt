import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { API_BASE_URL } from '../config/api.config';
import { clearApiDataCaches, sessionImages } from '../pwa/api-cache';
import { PrivacyService } from '../services/privacy.service';
import {
  AuthResponse,
  ChangePasswordRequest,
  LoginRequest,
  MeResponse,
  PasswordResetInfo,
  Role,
} from '../../shared/models/auth.model';

const TOKEN_KEY = 'adrifit_token';
const USER_KEY = 'adrifit_user';

interface StoredUser {
  userId: number;
  username: string;
  role: Role;
  mustChangePassword?: boolean;
  sandbox?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly privacy = inject(PrivacyService);

  private readonly _user = signal<StoredUser | null>(this.readUser());

  readonly user = this._user.asReadonly();
  readonly isAuthenticated = computed(() => this._user() !== null && this.getToken() !== null);
  readonly role = computed<Role | null>(() => this._user()?.role ?? null);
  /** New clients (and the trainer account created on the first start) log in with a temporary password and must change it first. */
  readonly mustChangePassword = computed(() => this._user()?.mustChangePassword === true);
  /** Logged in with a test account (test space). */
  readonly isTestAccount = computed(() => this._user()?.sandbox === true);

  login(credentials: LoginRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${API_BASE_URL}/auth/login`, credentials).pipe(
      tap((res) => this.storeSession(res))
    );
  }

  me(): Observable<MeResponse> {
    return this.http.get<MeResponse>(`${API_BASE_URL}/auth/me`);
  }

  // ── "¿Has olvidado tu contraseña?" ─────────────────────────────────────

  requestPasswordReset(emailOrUsername: string): Observable<void> {
    return this.http.post<void>(`${API_BASE_URL}/public/password-reset`, { emailOrUsername });
  }

  passwordResetInfo(token: string): Observable<PasswordResetInfo> {
    return this.http.get<PasswordResetInfo>(`${API_BASE_URL}/public/password-reset/${encodeURIComponent(token)}`);
  }

  /** Sets the new password; the answer signs the user in (see completeLogin). */
  resetPassword(token: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${API_BASE_URL}/public/password-reset/${encodeURIComponent(token)}`, { password });
  }

  /** The server ends every other session and answers with a new one for this device. */
  changePassword(request: ChangePasswordRequest): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${API_BASE_URL}/auth/change-password`, request).pipe(
      tap((res) => this.storeSession(res))
    );
  }

  /** Stores the session returned by a passkey sign-in. */
  completeLogin(res: AuthResponse): void {
    this.storeSession(res);
  }

  /**
   * Hook run right before the session is cleared (e.g. detach this device from push
   * notifications while the token is still valid). Registered by PushService consumers.
   */
  beforeLogout: (() => Promise<void>) | null = null;

  /** @param expired the token is no longer valid (401): skip the hook, just clear the session. */
  logout(expired = false): void {
    const hook = this.beforeLogout;
    if (!expired && hook && this.getToken()) {
      // Never let a slow/offline network block the logout.
      const timeout = new Promise<void>((resolve) => setTimeout(resolve, 3000));
      Promise.race([hook(), timeout]).catch(() => undefined).finally(() => this.clearSession());
      return;
    }
    this.clearSession(expired);
  }

  private clearSession(expired = false): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this._user.set(null);
    this.forgetSessionData();
    // Expired session: the login screen explains why the user is there.
    this.router.navigateByUrl(expired ? '/login?sesion=caducada' : '/login');
  }

  getToken(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  homeUrl(): string {
    const role = this.role();
    if (role === 'TRAINER') return this.mustChangePassword() ? '/trainer/settings' : '/trainer/hoy';
    if (role === 'CLIENT') return this.mustChangePassword() ? '/client/settings' : '/client/dashboard';
    return '/login';
  }

  redirectByRole(): void {
    this.router.navigateByUrl(this.homeUrl());
  }

  private storeSession(res: AuthResponse): void {
    // Another account signing in on this device without logging out first.
    if (this._user()?.userId !== res.userId) this.forgetSessionData();
    localStorage.setItem(TOKEN_KEY, res.token);
    this.saveUser({
      userId: res.userId,
      username: res.username,
      role: res.role,
      mustChangePassword: res.mustChangePassword,
      sandbox: res.sandbox === true,
    });
  }

  /** What a session leaves on the device: photos kept in memory and the service worker's API answers. */
  private forgetSessionData(): void {
    sessionImages.clear();
    this.privacy.forget();
    void clearApiDataCaches();
  }

  private saveUser(user: StoredUser): void {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    this._user.set(user);
  }

  private readUser(): StoredUser | null {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw || !localStorage.getItem(TOKEN_KEY)) {
      return null;
    }
    try {
      return JSON.parse(raw) as StoredUser;
    } catch {
      return null;
    }
  }
}
