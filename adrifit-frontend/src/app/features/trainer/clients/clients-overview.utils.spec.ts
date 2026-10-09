import { Client, ClientOverview } from '../../../shared/models/client.model';
import { ClientRow, matchesFilter, reviewCell, rowStatus, sortRows } from './clients-overview.utils';

describe('Client list rows', () => {
  const today = new Date(2026, 9, 9, 12, 0); // Friday 9 Oct 2026
  const client = (id: number, first: string, createdAt = '2026-03-01T10:00:00Z'): Client =>
    ({ id, userId: id, firstName: first, lastName: 'Test', createdAt });
  const ov = (extra: Partial<ClientOverview> = {}): ClientOverview => ({
    clientId: 1, subscriptionStatus: 'ACTIVE', planName: 'Premium', billingPeriod: 'MONTHLY', price: 85, messagingEnabled: true,
    overdueSince: null, accountActivated: true, lastTrainedOn: '2026-10-09', weeklyTraining: [3, 4, 3, 4], routineDaysPerWeek: 4,
    routineName: 'Torso pierna', routineEndsOn: null, withoutRoutine: false, withoutRoutineSince: null, risk: null,
    nextReviewDate: '2026-10-11', reviewState: 'DUE_SOON', reviewFrequencyDays: 7, pendingReportAt: null, reportCount: 4,
    adherencePct: 92, adherenceDone: 11, adherenceTotal: 12, ...extra,
  });
  const risk = (level: 'HIGH' | 'MEDIUM', extra = {}) => ({
    clientId: 1, clientFirstName: 'A', clientLastName: 'B', level, daysWithoutTraining: 12, lastTrainedOn: '2026-09-27', missedCheckIns: 0,
    trainedDays: null, windowDays: null, routineDaysPerWeek: 4, overduePayment: false, weeklyTraining: [3, 2, 1, 0], messagingEnabled: true, ...extra,
  });
  const row = (c: Client, o: ClientOverview): ClientRow => ({ client: c, o, name: `${c.firstName} Test`, status: rowStatus(c, o, today) });

  it('status light with its reason', () => {
    expect(rowStatus(client(1, 'Laura'), ov(), today)).toEqual(jasmine.objectContaining({ key: 'ok', label: 'Al día', reason: 'Entrenó hoy' }));
    expect(rowStatus(client(1, 'Pablo'), ov({ risk: risk('HIGH') }), today))
      .toEqual(jasmine.objectContaining({ key: 'risk', tone: 'danger', reason: 'Sin entrenar 12 días' }));
    expect(rowStatus(client(1, 'Marta'), ov({ overdueSince: '2026-10-03', risk: risk('MEDIUM', { daysWithoutTraining: 1, overduePayment: true }) }), today))
      .toEqual(jasmine.objectContaining({ key: 'payment', label: 'Pago pendiente', reason: 'Venció el sáb' }));
    expect(rowStatus(client(1, 'Ana'), ov({ withoutRoutine: true, withoutRoutineSince: '2026-10-04', lastTrainedOn: '2026-10-07' }), today))
      .toEqual(jasmine.objectContaining({ key: 'norutine', label: 'Sin rutina desde el dom', reason: 'Entrenó hace 2 días' }));
    expect(rowStatus(client(1, 'Javier', '2026-10-08T10:00:00Z'), ov({ accountActivated: false }), today))
      .toEqual(jasmine.objectContaining({ key: 'inactive', label: 'Sin activar cuenta', reason: 'Alta ayer' }));
    expect(rowStatus(client(1, 'Sara'), ov({ subscriptionStatus: 'PAUSED' }), today).key).toBe('paused');
    expect(rowStatus(client(1, 'Eva'), null, today).key).toBe('unknown');
  });

  it('filters and the risk order', () => {
    const rows = [
      row(client(1, 'Laura'), ov()),
      row(client(2, 'Marta'), ov({ overdueSince: '2026-10-03' })),
      row(client(3, 'Pablo'), ov({ risk: risk('HIGH') })),
      row(client(4, 'Ana'), ov({ withoutRoutine: true })),
      row(client(5, 'Bea'), ov({ risk: risk('MEDIUM', { daysWithoutTraining: 3, trainedDays: 2, windowDays: 14 }) })),
      row(client(6, 'Sara'), ov({ risk: risk('HIGH', { daysWithoutTraining: 20 }) })),
    ];
    expect(sortRows(rows, 'riesgo').map((r) => r.client.firstName)).toEqual(['Sara', 'Pablo', 'Marta', 'Bea', 'Ana', 'Laura']);
    expect(rows.filter((r) => matchesFilter(r, 'riesgo')).map((r) => r.client.firstName)).toEqual(['Pablo', 'Bea', 'Sara']);
    expect(rows.filter((r) => matchesFilter(r, 'pago')).map((r) => r.client.firstName)).toEqual(['Marta']);
    expect(rows.filter((r) => matchesFilter(r, 'sin-rutina')).map((r) => r.client.firstName)).toEqual(['Ana']);
    expect(rows.filter((r) => matchesFilter(r, 'al-dia')).map((r) => r.client.firstName)).toEqual(['Laura']);
  });

  it('next review: overdue, first one and after a sent check-in', () => {
    expect(reviewCell(ov({ nextReviewDate: '2026-10-05', reviewState: 'OVERDUE' }), today)).toEqual({ value: 'Hace 4 días', sub: 'Vencida', overdue: true });
    expect(reviewCell(ov({ reportCount: 0, nextReviewDate: '2026-10-15', reviewState: 'UPCOMING' }), today)?.value).toBe('Primera: 15 oct');
    expect(reviewCell(ov({ nextReviewDate: '2026-10-05', reviewState: 'OVERDUE', pendingReportAt: '2026-10-08T10:00:00Z' }), today)?.overdue).toBeFalse();
    expect(reviewCell(ov({ subscriptionStatus: null, nextReviewDate: null }), today)).toBeNull();
  });
});
