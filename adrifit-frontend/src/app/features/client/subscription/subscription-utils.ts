import { Payment, PaymentMethod } from '../../../shared/models/payment.model';

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTHS_LONG = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** Methods in the order of the mockup (Bizum first). Cash is never paid from the app. */
export const PAY_METHOD_ORDER: PaymentMethod[] = ['BIZUM', 'CARD', 'TRANSFER'];

/**
 * Day, month and year of an API date: "2026-10-01" (a LocalDate, taken as written, no time zone)
 * or an instant ("2026-10-01T08:30:00Z", in the local time of the phone).
 */
export function dateParts(value: string | null | undefined): { y: number; m: number; d: number } | null {
  if (!value) return null;
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (plain) return { y: +plain[1], m: +plain[2] - 1, d: +plain[3] };
  const date = new Date(value);
  if (isNaN(date.getTime())) return null;
  return { y: date.getFullYear(), m: date.getMonth(), d: date.getDate() };
}

/** "1 nov" (with the year when it is not `thisYear`: "1 nov 2025"). */
export function shortDay(value: string | null | undefined, thisYear = new Date().getFullYear()): string {
  const p = dateParts(value);
  if (!p) return '';
  return `${p.d} ${MONTHS_SHORT[p.m]}${p.y !== thisYear ? ' ' + p.y : ''}`;
}

/** "junio 2026" */
export function monthYear(value: string | null | undefined): string {
  const p = dateParts(value);
  return p ? `${MONTHS_LONG[p.m]} ${p.y}` : '';
}

/** "1/10–31/10" (with the years when the period crosses into another year: "1/12/2026–28/2/2027"). */
export function periodRange(start: string | null | undefined, end: string | null | undefined): string {
  const a = dateParts(start);
  const b = dateParts(end);
  if (!a || !b) return '';
  if (a.y !== b.y) return `${a.d}/${a.m + 1}/${a.y}–${b.d}/${b.m + 1}/${b.y}`;
  return `${a.d}/${a.m + 1}–${b.d}/${b.m + 1}`;
}

/** "VISA" → "Visa"; the generic brand of the gateway ("CARD") → "Tarjeta". */
export function cardBrandLabel(brand: string | null | undefined): string {
  const b = (brand ?? '').trim().toUpperCase();
  const known: Record<string, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard', AMEX: 'Amex' };
  if (known[b]) return known[b];
  if (!b || b === 'CARD') return 'Tarjeta';
  return b.charAt(0) + b.slice(1).toLowerCase();
}

/**
 * Second line of a payment in the history: how it was paid and when.
 * "Bizum · *** *** 412 · 2 sep", "Visa •••• 4242 · 1 ago", "Transferencia · confirmada 4 jul",
 * "Efectivo · 3 jun", "Visa •••• 4242 · devuelto 5 ago", "Anulado · 1 ago".
 */
export function paymentDetail(p: Payment, thisYear = new Date().getFullYear()): string {
  const parts: string[] = [];
  switch (p.method) {
    case 'BIZUM':
      parts.push('Bizum');
      if (p.bizumPhone) parts.push(p.bizumPhone);
      break;
    case 'CARD':
      parts.push(p.cardLast4 ? `${cardBrandLabel(p.cardBrand)} •••• ${p.cardLast4}` : 'Tarjeta');
      break;
    case 'TRANSFER':
      parts.push('Transferencia');
      break;
    case 'CASH':
      parts.push('Efectivo');
      break;
  }
  if (p.status === 'REFUNDED') {
    parts.push(`devuelto ${shortDay(p.refundedAt ?? p.paidAt ?? p.createdAt, thisYear)}`);
  } else if (p.status === 'CANCELLED') {
    if (!p.method) parts.push('Anulado');
    parts.push(shortDay(p.dueDate, thisYear));
  } else {
    const when = shortDay(p.paidAt ?? p.createdAt, thisYear);
    parts.push(p.method === 'TRANSFER' ? `confirmada ${when}` : when);
  }
  return parts.join(' · ');
}

/** Only digits, up to `max`. */
export function digits(value: string | null | undefined, max = 19): string {
  return (value ?? '').replace(/\D/g, '').slice(0, max);
}

/** "4242424242424242" → "4242 4242 4242 4242" (Amex: 4-6-5). */
export function formatCardNumber(value: string | null | undefined): string {
  const d = digits(value);
  if (/^3[47]/.test(d)) {
    return [d.slice(0, 4), d.slice(4, 10), d.slice(10, 15)].filter(Boolean).join(' ');
  }
  return d.replace(/(\d{4})(?=\d)/g, '$1 ');
}

/** Luhn check of a card number (spaces allowed). */
export function luhnValid(value: string | null | undefined): boolean {
  const d = digits(value, 30);
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** Typing "1228" → "12/28"; deleting keeps what is left. */
export function formatExpiry(value: string | null | undefined): string {
  const d = digits(value, 4);
  return d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
}

/** "12/28" → month 12, year 2028; null when it is not a real month or it is already past. */
export function parseExpiry(value: string | null | undefined, now = new Date()): { month: number; year: number } | null {
  const m = /^(\d{2})\/?(\d{2})$/.exec((value ?? '').replace(/\s/g, ''));
  if (!m) return null;
  const month = +m[1];
  const year = 2000 + +m[2];
  if (month < 1 || month > 12) return null;
  if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) return null;
  return { month, year };
}

/** Spanish mobile for Bizum: "612 345 678", "+34 612345678", "0034612345678" → "612345678"; null otherwise. */
export function spanishMobile(value: string | null | undefined): string | null {
  let d = digits(value, 20);
  if (d.startsWith('0034')) d = d.slice(4);
  else if (d.startsWith('34') && d.length === 11) d = d.slice(2);
  return /^[67]\d{8}$/.test(d) ? d : null;
}

/** "612345678" → "612 345 678" while typing. */
export function formatPhone(value: string | null | undefined): string {
  const raw = (value ?? '').trim();
  const prefix = raw.startsWith('+') ? '+' : '';
  const d = digits(raw, 13);
  if (prefix || d.length > 9) return prefix + d;
  return d.replace(/^(\d{3})(\d{1,3})?(\d{1,3})?$/, (_m, a, b, c) => [a, b, c].filter(Boolean).join(' '));
}
