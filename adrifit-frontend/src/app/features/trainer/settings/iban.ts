/**
 * IBAN checks in the browser, the same as BankDetailsService.validIban on the server:
 * 2 letters + 2 check digits + 10–30 letters/digits, 24 characters in Spain (ES + 22 digits), mod 97 = 1.
 */
export type IbanState = 'empty' | 'incomplete' | 'valid' | 'invalid';

/** Without spaces or dashes, in upper case. */
export function normalizeIban(iban: string): string {
  return (iban ?? '').replace(/[\s-]/g, '').toUpperCase();
}

/** ES91 2100 0418 4502 0005 1332 (groups of four). */
export function formatIban(iban: string): string {
  return normalizeIban(iban).replace(/(.{4})(?!$)/g, '$1 ');
}

function mod97(iban: string): number {
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const c of rearranged) {
    const digits = /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c;
    for (const d of digits) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest;
}

export function ibanState(raw: string): IbanState {
  const iban = normalizeIban(raw);
  if (!iban) return 'empty';
  if (/[^A-Z0-9]/.test(iban)) return 'invalid';
  const spanish = iban.startsWith('ES');
  if (spanish && iban.length < 24) return /^ES\d*$/.test(iban) ? 'incomplete' : 'invalid';
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban) || (spanish && iban.length !== 24)) {
    return iban.length < 14 && /^[A-Z]{0,2}\d*$/.test(iban) ? 'incomplete' : 'invalid';
  }
  return mod97(iban) === 1 ? 'valid' : 'invalid';
}
