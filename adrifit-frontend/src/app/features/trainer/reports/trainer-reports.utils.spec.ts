import { WeeklyReport } from '../../../shared/models/report.model';
import { defaultSort, matchesName, missedReviews, queueAfter, sentAgo, sentOn } from './trainer-reports.utils';

describe('Check-ins page', () => {
  const report = (id: number, status: 'PENDING' | 'REVIEWED' = 'PENDING'): WeeklyReport =>
    ({ id, clientId: id, weight: 70, status, createdAt: `2026-10-0${id}T08:00:00Z`, photos: [] });

  it('searches the name without accents and by words', () => {
    expect(matchesName('María López', 'maria lop')).toBeTrue();
    expect(matchesName('María López', '  ')).toBeTrue();
    expect(matchesName('María López', 'carlos')).toBeFalse();
  });

  it('counts the reviews missed in a row', () => {
    expect(missedReviews({ daysUntil: 2, frequencyDays: 7 })).toBe(0);
    expect(missedReviews({ daysUntil: -1, frequencyDays: 7 })).toBe(1);
    expect(missedReviews({ daysUntil: -7, frequencyDays: 7 })).toBe(1);
    expect(missedReviews({ daysUntil: -8, frequencyDays: 7 })).toBe(2);
    expect(missedReviews({ daysUntil: -31, frequencyDays: 30 })).toBe(2);
  });

  it('"Enviar y siguiente" opens the next pending one, wrapping round, never the same', () => {
    const list = [report(1), report(2, 'REVIEWED'), report(3), report(4)];
    expect(queueAfter(list, 1)?.id).toBe(3);
    expect(queueAfter(list, 4)?.id).toBe(1);
    expect(queueAfter([report(1)], 1)).toBeNull();
    expect(queueAfter(list, 99)?.id).toBe(1);
  });

  it('sorts pending ones by the oldest and the rest by the newest', () => {
    expect(defaultSort('pending')).toBe('oldest');
    expect(defaultSort('reviewed')).toBe('newest');
    expect(defaultSort('all')).toBe('newest');
  });

  it('says when it was sent', () => {
    const now = new Date(2026, 9, 9, 12, 0);
    expect(sentAgo(new Date(2026, 9, 9, 11, 40).toISOString(), now)).toBe('hace 20 min');
    expect(sentAgo(new Date(2026, 9, 9, 7, 0).toISOString(), now)).toBe('hace 5 h');
    expect(sentAgo(new Date(2026, 9, 8, 22, 0).toISOString(), now)).toBe('ayer');
    expect(sentAgo(new Date(2026, 9, 5, 9, 0).toISOString(), now)).toBe('hace 4 días');
    expect(sentAgo(new Date(2026, 8, 20, 9, 0).toISOString(), now)).toBe('20 sept');
    expect(sentOn('2026-10-05', false)).toBe('Lunes 5 oct');
    expect(sentOn(new Date(2026, 9, 8, 7, 46).toISOString())).toBe('Jueves 8 oct, 07:46');
  });
});
