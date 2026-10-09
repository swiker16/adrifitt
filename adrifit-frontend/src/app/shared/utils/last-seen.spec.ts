import { lastSeenLabel } from './last-seen';

describe('lastSeenLabel', () => {
  const now = new Date('2026-10-09T12:00:00').getTime();
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('says nothing without a date', () => {
    expect(lastSeenLabel(null, now)).toBeNull();
    expect(lastSeenLabel(undefined, now)).toBeNull();
    expect(lastSeenLabel('no es una fecha', now)).toBeNull();
  });

  it('counts minutes, hours and days', () => {
    expect(lastSeenLabel(ago(20_000), now)).toBe('Última vez hace un momento');
    expect(lastSeenLabel(ago(5 * 60_000), now)).toBe('Última vez hace 5 min');
    expect(lastSeenLabel(ago(59 * 60_000), now)).toBe('Última vez hace 59 min');
    expect(lastSeenLabel(ago(2 * 3_600_000), now)).toBe('Última vez hace 2 h');
    expect(lastSeenLabel(ago(26 * 3_600_000), now)).toBe('Última vez hace 1 día');
    expect(lastSeenLabel(ago(3 * 86_400_000), now)).toBe('Última vez hace 3 días');
  });

  it('gives the date after a week, and never a future time', () => {
    expect(lastSeenLabel(new Date('2026-09-28T09:00:00').toISOString(), now)).toBe('Última vez el 28 de septiembre');
    expect(lastSeenLabel(new Date(now + 60_000).toISOString(), now)).toBe('Última vez hace un momento');
  });
});
