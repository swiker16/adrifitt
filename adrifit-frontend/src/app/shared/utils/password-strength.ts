/**
 * How strong a new password is (restablecer and activar cuenta). The server only asks for 8 characters;
 * the other two rules are advice, shown ticked as the person types.
 */
export interface PasswordChecks {
  /** At least 8 characters (the only one the server enforces). */
  length: boolean;
  /** Letters and numbers. */
  mix: boolean;
  /** A symbol, or 12 characters or more. */
  strong: boolean;
}

export type PasswordLevel = 0 | 1 | 2 | 3;

export function passwordChecks(p: string): PasswordChecks {
  return {
    length: p.length >= 8,
    mix: /[a-zA-Z]/.test(p) && /\d/.test(p),
    strong: /[^a-zA-Z0-9]/.test(p) || p.length >= 12,
  };
}

/** 0 bars under 8 characters; then one for the length and one for each of the other two rules. */
export function passwordLevel(p: string): PasswordLevel {
  const c = passwordChecks(p);
  if (!c.length) return 0;
  return (1 + (c.mix ? 1 : 0) + (c.strong ? 1 : 0)) as PasswordLevel;
}
