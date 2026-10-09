import { ReviewScheduleItem, TrainerTask } from '../../../shared/models/task.model';
import { byDueDate, dueLabel, mondayOf, parseQuickTask, reviewWeek, reviewsThisWeek, weekRangeLabel } from './trainer-tasks.utils';

describe('Reviews and tasks page', () => {
  // Thursday 8 October 2026.
  const today = '2026-10-08';
  const clients = [
    { id: 1, firstName: 'Pablo', lastName: 'Navarro' },
    { id: 2, firstName: 'Pablo', lastName: 'Ruiz' },
    { id: 3, firstName: 'Marta', lastName: 'Gil' },
    { id: 4, firstName: 'Ana', lastName: 'Pérez' },
  ];

  describe('quick add', () => {
    it('reads the client, the type and the date', () => {
      const q = parseQuickTask('Llamar a @pablo nav para ver qué le pasa mañana', clients, today);
      expect(q.clientId).toBe(1);
      expect(q.type).toBe('CALL');
      expect(q.dueDate).toBe('2026-10-09');
      expect(q.title).toBe('Llamar a Pablo Navarro para ver qué le pasa');
      expect(q.tokens.map((t) => t.label)).toEqual(['@Pablo Navarro', 'Llamada', 'mañana']);
    });

    it('asks which one when the name matches more than one client', () => {
      const q = parseQuickTask('Llamar a @pablo', clients, today);
      expect(q.clientId).toBeNull();
      expect(q.tokens[0].ok).toBeFalse();
      expect(parseQuickTask('Cobrar a @gil la cuota', clients, today).clientId).toBe(3);
      expect(parseQuickTask('Revisar dieta de @ANA', clients, today).clientId).toBe(4);
    });

    it('keeps the name in the title as the client is called', () => {
      expect(parseQuickTask('Cobrar a @marta la cuota de octubre', clients, today).title).toBe('Cobrar a Marta la cuota de octubre');
      expect(parseQuickTask('Cobrar a @marta la cuota de octubre', clients, today).type).toBe('PAYMENT');
    });

    it('understands simple dates and leaves them out of the title', () => {
      expect(parseQuickTask('Preparar rutina hoy', clients, today).dueDate).toBe(today);
      expect(parseQuickTask('Preparar rutina pasado mañana', clients, today).dueDate).toBe('2026-10-10');
      const fri = parseQuickTask('Preparar rutina para el viernes', clients, today);
      expect(fri.dueDate).toBe('2026-10-09');
      expect(fri.title).toBe('Preparar rutina');
      // Same weekday as today: next week's.
      expect(parseQuickTask('Grabar vídeo el jueves', clients, today).dueDate).toBe('2026-10-15');
      expect(parseQuickTask('Grabar vídeo el 12/10', clients, today).dueDate).toBe('2026-10-12');
      // Already passed this year: next year's.
      expect(parseQuickTask('Grabar vídeo el 3 de octubre', clients, today).dueDate).toBe('2027-10-03');
      expect(parseQuickTask('Grabar vídeo en 3 días', clients, today).dueDate).toBe('2026-10-11');
      // "por la mañana" is not a date.
      expect(parseQuickTask('Entrenar por la mañana', clients, today).dueDate).toBeNull();
    });

    it('reads the priority and type tags', () => {
      const q = parseQuickTask('Revisar técnica #otro !alta', clients, today);
      expect(q.type).toBe('OTHER');
      expect(q.priority).toBe('HIGH');
      expect(q.title).toBe('Revisar técnica');
      expect(parseQuickTask('Algo urgente', clients, today).priority).toBe('HIGH');
      expect(parseQuickTask('Preparar plan', clients, today).type).toBe('TASK');
    });

    it('needs a title besides the client and the date', () => {
      expect(parseQuickTask('mañana', clients, today).title).toBe('');
    });
  });

  describe('calendar', () => {
    const item = (over: Partial<ReviewScheduleItem>): ReviewScheduleItem => ({
      clientId: 1, clientName: 'Sara Romero', planName: 'Premium', frequencyDays: 7, lastReviewDate: null,
      nextReviewDate: today, daysUntil: 0, state: 'DUE_SOON', pendingReportId: null, pendingReportAt: null,
      lastReminderAt: null, remindedToday: false, ...over,
    });

    it('labels the week', () => {
      expect(mondayOf(today)).toBe('2026-10-05');
      expect(weekRangeLabel('2026-10-05')).toBe('5 – 11 octubre');
      expect(weekRangeLabel('2026-09-28')).toBe('28 septiembre – 4 octubre');
    });

    it('puts overdue ones without check-in in their column and the rest on their day', () => {
      const schedule = [
        item({ clientId: 1, nextReviewDate: '2026-09-29', daysUntil: -9, state: 'OVERDUE' }),
        item({ clientId: 2, clientName: 'David Sanz', nextReviewDate: '2026-10-07', daysUntil: -1, state: 'OVERDUE', pendingReportId: 50 }),
        item({ clientId: 3, clientName: 'Hugo Blanco', nextReviewDate: '2026-10-09', daysUntil: 1 }),
        item({ clientId: 4, clientName: 'Marta Gil', lastReviewDate: '2026-10-05', nextReviewDate: '2026-10-12', daysUntil: 4, state: 'UPCOMING' }),
        item({ clientId: 5, clientName: 'Iván Mora', nextReviewDate: '2026-09-20', daysUntil: -18, state: 'OVERDUE', pendingReportId: 51 }),
      ];
      const w = reviewWeek(schedule, '2026-10-05', today);
      expect(w.overdue.map((e) => [e.short, e.kind, e.daysLate])).toEqual([['Iván M.', 'pending', 18], ['Sara R.', 'overdue', 9]]);
      expect(w.overdueWithoutReport).toBeTrue();
      expect(w.days[0].entries.map((e) => [e.short, e.kind])).toEqual([['Marta G.', 'done']]);
      expect(w.days[2].entries.map((e) => [e.short, e.kind, e.query])).toEqual([['David S.', 'pending', { id: 50 }]]);
      expect(w.days[3].today).toBeTrue();
      expect(w.days[4].entries.map((e) => e.short)).toEqual(['Hugo B.']);

      // Next week: Marta on Monday and Hugo again on Friday, every 7 days.
      const next = reviewWeek(schedule, '2026-10-12', today);
      expect(next.days[0].entries.map((e) => e.short)).toEqual(['Marta G.']);
      expect(next.days[4].entries.map((e) => e.short)).toEqual(['Hugo B.']);
      expect(next.overdue.length).toBe(2);

      // This week: Marta (done), David, Hugo, and Sara is not of this week; overdue ones of this week count.
      expect(reviewsThisWeek(schedule, today)).toBe(3);
    });
  });

  describe('task list', () => {
    const task = (over: Partial<TrainerTask>): TrainerTask => ({
      id: 1, title: 'x', description: null, clientId: null, clientName: null, type: 'TASK', priority: 'MEDIUM',
      status: 'PENDING', dueDate: null, overdue: false, autoGenerated: false, completedAt: null, createdAt: today, ...over,
    });

    it('labels the due date', () => {
      expect(dueLabel(task({ dueDate: '2026-10-03' }), today)).toBe('3 oct · vencida');
      expect(dueLabel(task({ dueDate: today }), today)).toBe('Hoy');
      expect(dueLabel(task({ dueDate: '2026-10-09' }), today)).toBe('Mañana');
      expect(dueLabel(task({ dueDate: '2026-10-10' }), today)).toBe('Sáb 10 oct');
      expect(dueLabel(task({}), today)).toBe('Sin fecha');
    });

    it('sorts pending first and by due date, without date last', () => {
      const list = [task({ id: 1 }), task({ id: 2, dueDate: '2026-10-10' }), task({ id: 3, status: 'DONE', dueDate: '2026-10-01' }), task({ id: 4, dueDate: '2026-10-03' })];
      expect([...list].sort(byDueDate).map((t) => t.id)).toEqual([4, 2, 1, 3]);
    });
  });
});
