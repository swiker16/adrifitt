import { Payment } from '../../../shared/models/payment.model';
import {
  cardBrandLabel,
  formatCardNumber,
  formatExpiry,
  formatPhone,
  luhnValid,
  monthYear,
  parseExpiry,
  paymentDetail,
  periodRange,
  shortDay,
  spanishMobile,
} from './subscription-utils';

const pay = (over: Partial<Payment>): Payment => ({
  id: 1, clientId: 1, clientName: 'Laura', subscriptionId: 1, concept: 'Cuota', amount: 79, currency: 'EUR',
  status: 'PAID', method: null, dueDate: '2026-09-10', periodStart: null, periodEnd: null, paidAt: null,
  refundedAt: null, providerReference: null, cardBrand: null, cardLast4: null, bizumPhone: null, failedAttempts: 0,
  lastFailureReason: null, trainerNotes: null, overdue: false, createdAt: '2026-09-01T08:00:00Z', transferNotifiedAt: null,
  ...over,
});

describe('Suscripción y pagos · utils', () => {
  it('formats dates like the mockup', () => {
    expect(shortDay('2026-11-01', 2026)).toBe('1 nov');
    expect(shortDay('2025-11-01', 2026)).toBe('1 nov 2025');
    expect(monthYear('2026-06-14')).toBe('junio 2026');
    expect(periodRange('2026-10-01', '2026-10-31')).toBe('1/10–31/10');
    expect(periodRange('2026-12-01', '2027-02-28')).toBe('1/12/2026–28/2/2027');
  });

  it('describes how each payment was made', () => {
    expect(paymentDetail(pay({ method: 'BIZUM', bizumPhone: '*** *** 412', paidAt: '2026-09-02T10:00:00Z' }), 2026))
      .toBe('Bizum · *** *** 412 · 2 sep');
    expect(paymentDetail(pay({ method: 'CARD', cardBrand: 'VISA', cardLast4: '4242', paidAt: '2026-08-01T10:00:00Z' }), 2026))
      .toBe('Visa •••• 4242 · 1 ago');
    expect(paymentDetail(pay({ method: 'TRANSFER', paidAt: '2026-07-04T10:00:00Z' }), 2026))
      .toBe('Transferencia · confirmada 4 jul');
    expect(paymentDetail(pay({ status: 'CANCELLED', dueDate: '2026-08-10' }), 2026)).toBe('Anulado · 10 ago');
    expect(paymentDetail(pay({ status: 'REFUNDED', method: 'CASH', refundedAt: '2026-08-05T10:00:00Z' }), 2026))
      .toBe('Efectivo · devuelto 5 ago');
    expect(cardBrandLabel('CARD')).toBe('Tarjeta');
    expect(cardBrandLabel('MASTERCARD')).toBe('Mastercard');
  });

  it('formats and checks card data', () => {
    expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
    expect(formatCardNumber('378282246310005')).toBe('3782 822463 10005');
    expect(luhnValid('4242 4242 4242 4242')).toBeTrue();
    expect(luhnValid('4242 4242 4242 4241')).toBeFalse();
    expect(formatExpiry('1228')).toBe('12/28');
    expect(formatExpiry('1')).toBe('1');
    const now = new Date(2026, 9, 9);
    expect(parseExpiry('12/28', now)).toEqual({ month: 12, year: 2028 });
    expect(parseExpiry('10/26', now)).toEqual({ month: 10, year: 2026 });
    expect(parseExpiry('09/26', now)).toBeNull();
    expect(parseExpiry('13/28', now)).toBeNull();
  });

  it('accepts Spanish mobiles for Bizum', () => {
    expect(spanishMobile('612 345 678')).toBe('612345678');
    expect(spanishMobile('+34 712345678')).toBe('712345678');
    expect(spanishMobile('0034612345678')).toBe('612345678');
    expect(spanishMobile('912345678')).toBeNull();
    expect(formatPhone('612345678')).toBe('612 345 678');
    expect(formatPhone('6123')).toBe('612 3');
  });
});
