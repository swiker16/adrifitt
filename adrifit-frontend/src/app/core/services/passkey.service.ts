import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, Observable, tap } from 'rxjs';
import { AuthResponse } from '../../shared/models/auth.model';
import { apiErrorMessage } from '../../shared/utils/download';
import { API_BASE_URL } from '../config/api.config';

/** Set when a passkey is created or used in this browser (see hasPasskeyOnDevice). */
const DEVICE_HINT_KEY = 'adrifit_passkey_device';

export interface Passkey {
  id: number;
  name: string;
  /** Synced across the user's devices (iCloud Keychain, Google Password Manager...). */
  synced: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Ids of the passkeys created on this device (by any account), newest last. */
const DEVICE_PASSKEYS_KEY = 'adrifit_device_passkeys';

interface CeremonyOptions {
  requestId: string;
  /** Standard WebAuthn options JSON (binary fields base64url). */
  publicKey: any;
}

/**
 * Passkeys (WebAuthn): Face ID / Touch ID, Android fingerprint, Windows Hello...
 * Converts between the JSON used by the API and the ArrayBuffers the browser expects.
 */
@Injectable({ providedIn: 'root' })
export class PasskeyService {
  private readonly http = inject(HttpClient);
  private readonly base = API_BASE_URL;
  private conditionalAbort: AbortController | null = null;

  /** WebAuthn available in this browser. */
  isSupported(): boolean {
    return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
  }

  /** The device has a built-in biometric/PIN authenticator (Face ID, fingerprint, Hello). */
  async hasPlatformAuthenticator(): Promise<boolean> {
    if (!this.isSupported()) return false;
    try {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      return false;
    }
  }

  /** Friendly name of the local biometric method for UI texts. */
  biometricLabel(): string {
    const ua = navigator.userAgent;
    if (/iPhone|iPad/.test(ua)) return 'Face ID o Touch ID';
    if (/Macintosh/.test(ua)) return 'Touch ID';
    if (/Android/.test(ua)) return 'tu huella o reconocimiento facial';
    if (/Windows/.test(ua)) return 'Windows Hello';
    return 'la biometría de tu dispositivo';
  }

  list(): Observable<Passkey[]> {
    return this.http.get<Passkey[]>(`${this.base}/passkeys`);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/passkeys/${id}`).pipe(tap(() => this.forgetDevicePasskey(id)));
  }

  /**
   * Ids of the passkeys created on this device. The server can't tell which passkey belongs to which
   * device, so Ajustes uses this to show "this device's" passkey. Only ids (nothing secret): it is
   * kept across sessions, and another account's ids simply never appear in this account's list.
   */
  devicePasskeyIds(): number[] {
    try {
      const ids = JSON.parse(localStorage.getItem(DEVICE_PASSKEYS_KEY) ?? '[]');
      return Array.isArray(ids) ? ids.filter((id): id is number => typeof id === 'number') : [];
    } catch {
      return [];
    }
  }

  private rememberDevicePasskey(id: number): void {
    // A short list is plenty: a device rarely holds more than a few accounts.
    this.saveDevicePasskeys([...this.devicePasskeyIds().filter((x) => x !== id), id].slice(-20));
  }

  private forgetDevicePasskey(id: number): void {
    const ids = this.devicePasskeyIds();
    if (ids.includes(id)) this.saveDevicePasskeys(ids.filter((x) => x !== id));
  }

  private saveDevicePasskeys(ids: number[]): void {
    try {
      localStorage.setItem(DEVICE_PASSKEYS_KEY, JSON.stringify(ids));
    } catch {
      /* storage blocked: Ajustes just won't know which passkey is this device's */
    }
  }

  /**
   * Creates a passkey for the logged-in user (shows the system Face ID / fingerprint sheet).
   * The server asks for the current password first (409 when it's wrong).
   */
  async register(password: string, name?: string): Promise<Passkey> {
    this.abortConditional();
    let options: CeremonyOptions;
    try {
      options = await firstValueFrom(this.http.post<CeremonyOptions>(`${this.base}/passkeys/register/options`, { password }));
    } catch (err) {
      const status = (err as { status?: number })?.status;
      throw status === 400 || status === 409 || status === 429 ? new PasskeyPasswordError(err) : err;
    }
    const pk = options.publicKey;
    const publicKey: PublicKeyCredentialCreationOptions = {
      ...pk,
      challenge: toBuffer(pk.challenge),
      user: { ...pk.user, id: toBuffer(pk.user.id) },
      excludeCredentials: (pk.excludeCredentials ?? []).map((c: any) => ({ ...c, id: toBuffer(c.id) })),
    };
    stripNulls(publicKey);
    const credential = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!credential) throw new Error('cancelled');
    const response = credential.response as AuthenticatorAttestationResponse;
    const json = {
      id: credential.id,
      rawId: toBase64Url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        attestationObject: toBase64Url(response.attestationObject),
        transports: typeof response.getTransports === 'function' ? response.getTransports() : [],
      },
      clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
      ...(credential.authenticatorAttachment ? { authenticatorAttachment: credential.authenticatorAttachment } : {}),
    };
    const created = await firstValueFrom(
      this.http.post<Passkey>(`${this.base}/passkeys/register/finish`, {
        requestId: options.requestId,
        credential: json,
        name: name || null,
      })
    );
    this.rememberOnDevice(true);
    this.rememberDevicePasskey(created.id);
    return created;
  }

  /**
   * Signs in with a passkey. {@code conditional} = passkey autofill in the username field
   * (resolves only if the user picks a passkey from the suggestions).
   */
  async signIn(conditional = false): Promise<AuthResponse> {
    this.abortConditional();
    const options = await firstValueFrom(this.http.post<CeremonyOptions>(`${this.base}/auth/passkey/options`, {}));
    const pk = options.publicKey;
    const publicKey: PublicKeyCredentialRequestOptions = {
      ...pk,
      challenge: toBuffer(pk.challenge),
      allowCredentials: (pk.allowCredentials ?? []).map((c: any) => ({ ...c, id: toBuffer(c.id) })),
    };
    stripNulls(publicKey);
    const request: CredentialRequestOptions = { publicKey };
    if (conditional) {
      this.conditionalAbort = new AbortController();
      request.signal = this.conditionalAbort.signal;
      (request as any).mediation = 'conditional';
    }
    const credential = (await navigator.credentials.get(request)) as PublicKeyCredential | null;
    if (!credential) throw new Error('cancelled');
    const response = credential.response as AuthenticatorAssertionResponse;
    const json = {
      id: credential.id,
      rawId: toBase64Url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: toBase64Url(response.clientDataJSON),
        authenticatorData: toBase64Url(response.authenticatorData),
        signature: toBase64Url(response.signature),
        userHandle: response.userHandle ? toBase64Url(response.userHandle) : null,
      },
      clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
      ...(credential.authenticatorAttachment ? { authenticatorAttachment: credential.authenticatorAttachment } : {}),
    };
    try {
      const res = await firstValueFrom(
        this.http.post<AuthResponse>(`${this.base}/auth/passkey/finish`, { requestId: options.requestId, credential: json })
      );
      this.rememberOnDevice(true);
      return res;
    } catch (err) {
      // 401: the server no longer knows this passkey (deleted): the device has none that works.
      if ((err as { status?: number })?.status === 401) this.rememberOnDevice(false);
      throw err;
    }
  }

  async conditionalMediationAvailable(): Promise<boolean> {
    try {
      return this.isSupported() && !!(PublicKeyCredential as any).isConditionalMediationAvailable
        && (await (PublicKeyCredential as any).isConditionalMediationAvailable());
    } catch {
      return false;
    }
  }

  /**
   * A passkey was created or used in this browser (login: "Clave de acceso guardada").
   * Only a hint for this device: WebAuthn never tells a page which passkeys are saved.
   */
  hasPasskeyOnDevice(): boolean {
    try {
      return localStorage.getItem(DEVICE_HINT_KEY) === '1';
    } catch {
      return false;
    }
  }

  private rememberOnDevice(saved: boolean): void {
    try {
      if (saved) localStorage.setItem(DEVICE_HINT_KEY, '1');
      else localStorage.removeItem(DEVICE_HINT_KEY);
    } catch {
      // Storage blocked (private mode): the login just shows the generic help.
    }
  }

  abortConditional(): void {
    if (this.conditionalAbort) {
      this.conditionalAbort.abort();
      this.conditionalAbort = null;
    }
  }
}

/** The password typed to create a passkey was refused (wrong, missing or too many attempts). */
export class PasskeyPasswordError extends Error {
  constructor(cause: unknown) {
    super(apiErrorMessage(cause, 'La contraseña no es correcta.'));
    this.name = 'PasskeyPasswordError';
  }
}

/** This device already holds a passkey of the account (WebAuthn excludeCredentials). */
export function isPasskeyAlreadyHere(err: unknown): boolean {
  return (err as { name?: string })?.name === 'InvalidStateError';
}

/** True when the user closed/cancelled the system sheet (not a real error). */
export function isPasskeyCancel(err: unknown): boolean {
  const name = (err as { name?: string })?.name;
  return name === 'NotAllowedError' || name === 'AbortError' || (err as Error)?.message === 'cancelled';
}

function toBuffer(value: string): ArrayBuffer {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Some browsers reject explicit nulls in WebAuthn dictionaries. */
function stripNulls(obj: any): void {
  for (const key of Object.keys(obj)) {
    if (obj[key] === null) delete obj[key];
    else if (typeof obj[key] === 'object' && !(obj[key] instanceof ArrayBuffer) && !Array.isArray(obj[key])) stripNulls(obj[key]);
  }
}
