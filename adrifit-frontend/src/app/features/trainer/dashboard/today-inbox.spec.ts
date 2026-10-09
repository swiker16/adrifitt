import { TrainerDashboard } from '../../../shared/models/dashboard.model';
import { buildInbox, busiestDay, euros, inboxCounts, weekCells } from './today-inbox';

describe('Hoy inbox', () => {
  const now = new Date(2026, 9, 9, 12, 0); // Friday 9 Oct 2026, 12:00
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const person = (id: number, first: string) => ({ clientId: id, clientFirstName: first, clientLastName: 'Test' });

  const dashboard = (extra: Partial<TrainerDashboard> = {}): TrainerDashboard => ({
    reportsWithoutFeedback: [{ reportId: 1, ...person(1, 'Laura'), reportDate: ago(2), weight: 66.8, photoCount: 6, weightChange: -0.4,
      comments: 'Más energía', checkInNumber: 12 }],
    reportsPendingFeedback: 1,
    pendingReviews: [
      // Laura sent hers (above); Pablo didn't, 5 days late; Sara's is next week.
      { ...person(1, 'Laura'), planName: 'Premium', renewalDate: '2026-11-01', nextReviewDate: '2026-10-08', daysSinceLastReview: 8, messagingEnabled: true },
      { ...person(3, 'Pablo'), planName: 'Premium', renewalDate: '2026-11-01', nextReviewDate: '2026-10-04', daysSinceLastReview: 12, messagingEnabled: false },
      { ...person(4, 'Sara'), planName: 'Básica', renewalDate: '2026-11-01', nextReviewDate: '2026-10-14', daysSinceLastReview: 1, messagingEnabled: true },
    ],
    overduePayments: [{ paymentId: 9, ...person(5, 'Marta'), concept: 'Plan Premium', amount: 85, dueDate: '2026-10-03', daysOverdue: 6,
      method: 'TRANSFER', transferNotifiedAt: null, messagingEnabled: true }],
    overduePaymentsCount: 3,
    unreadConversations: [{ ...person(6, 'David'), unreadCount: 2, lastMessage: '¿Está bien la bajada?', firstUnreadAt: ago(1) }],
    videosToReview: [],
    pendingVideos: 0,
    endingWorkouts: [{ ...person(7, 'Ana'), workoutId: 3, workoutName: 'Hipertrofia 4 días', durationWeeks: 8, weeksCompleted: 8,
      assignedOn: '2026-08-17', endsOn: '2026-10-11' }],
    endingWorkoutsCount: 1,
    clientsWithoutWorkouts: [],
    clientsWithoutWorkout: 0,
    leadsToReview: [{ leadId: 4, firstName: 'Javier', lastName: 'López', status: 'NEW', objective: 'Perder grasa', planName: 'Premium',
      receivedAt: ago(26) }],
    pendingLeads: 1,
    weekAgenda: [],
    ...extra,
  } as unknown as TrainerDashboard);

  it('puts what only the trainer can resolve first, the oldest compared with what it should wait first', () => {
    const items = buildInbox(dashboard(), now);
    expect(items.map((i) => i.kind)).toEqual(['payment', 'checkin', 'message', 'routine-end', 'lead', 'checkin-late']);
    expect(items[0].detail).toBe('Plan Premium · 85 € · venció el 3 oct · transferencia');
    expect(items[0].action).toEqual(jasmine.objectContaining({ label: 'Recordar', link: ['/trainer/messages'], query: { clientId: 5 } }));
  });

  it('builds each row with its tag, detail, age and action', () => {
    const [checkin] = buildInbox(dashboard(), now).filter((i) => i.kind === 'checkin');
    expect(checkin.tag).toBe('Seguimiento nº 12');
    expect(checkin.detail).toBe('6 fotos · 66,8 kg (−0,4) · “Más energía”');
    expect(checkin.age).toBe('hace 2 h');
    expect(checkin.action).toEqual(jasmine.objectContaining({ label: 'Revisar', primary: true, query: { tab: 'progreso' } }));

    const routine = buildInbox(dashboard(), now).find((i) => i.kind === 'routine-end')!;
    expect(routine.tag).toBe('Rutina termina el domingo');
    expect(routine.detail).toBe('Hipertrofia 4 días · 8 de 8 semanas completadas');
    expect(routine.action.query).toEqual({ tab: 'plan', asignar: 'rutina' });

    const late = buildInbox(dashboard(), now).find((i) => i.kind === 'checkin-late')!;
    expect(late.name).toBe('Pablo Test');
    // No chat in his plan: the file instead of "Recordar".
    expect(late.action.label).toBe('Ver ficha');
    expect(buildInbox(dashboard(), now).find((i) => i.kind === 'lead')!.age).toBe('ayer');
  });

  it('counts every pending item, beyond the rows the lists bring', () => {
    // 1 check-in + Pablo's late one · 3 overdue payments (2 not listed) · 1 chat · 1 routine + 1 request.
    expect(inboxCounts(dashboard(), now)).toEqual({ all: 8, checkins: 2, payments: 3, messages: 1 });
  });

  it('a transfer the client says it made asks to confirm it', () => {
    const d = dashboard();
    d.overduePayments[0].transferNotifiedAt = ago(5);
    const pay = buildInbox(d, now).find((i) => i.kind === 'payment')!;
    expect(pay.tag).toBe('Transferencia por confirmar');
    expect(pay.action.label).toBe('Confirmar');
  });

  it('lays out this week and says which day is busiest', () => {
    const cells = weekCells([
      { date: '2026-10-07', type: 'REVIEW_DONE', ...person(1, 'Laura'), amount: null },
      { date: '2026-10-09', type: 'PAYMENT', ...person(2, 'Carlos'), amount: 117 },
      { date: '2026-10-11', type: 'REVIEW', ...person(3, 'Pablo'), amount: null },
      { date: '2026-10-11', type: 'REVIEW', ...person(4, 'Sara'), amount: null },
      { date: '2026-10-11', type: 'PAYMENT', ...person(5, 'Marta'), amount: 85 },
    ], now);
    expect(cells.map((c) => c.letter).join('')).toBe('LMXJVSD');
    expect(cells.map((c) => c.state)).toEqual(['past', 'past', 'past', 'past', 'today', 'future', 'future']);
    expect(cells.map((c) => c.items.length)).toEqual([0, 0, 1, 0, 1, 0, 3]);
    expect(busiestDay(cells)).toBe('El domingo se concentran 2 revisiones y 1 cobro.');
    expect(busiestDay(weekCells([], now))).toBeNull();
  });

  it('groups thousands as the rest of the app', () => {
    expect(euros(2040)).toBe('2.040 €');
    expect(euros(85.5)).toBe('85,50 €');
    expect(euros(0)).toBe('0 €');
  });
});
