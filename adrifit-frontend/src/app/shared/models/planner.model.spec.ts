import { WeekSection, dayForWeekday, weekdayOf, weekdaysLabel } from './planner.model';
import { hhmm } from '../../features/client/reminders/client-reminders';

const section = (configured: boolean, week: (number | null)[]): WeekSection => ({
  planId: 1, planName: 'PPL', days: [{ dayNumber: 1, name: 'Espalda' }, { dayNumber: 2, name: 'Pecho' }],
  week: week.map((dayNumber, i) => ({ weekday: i + 1, dayNumber })), configured,
});

describe('Mi semana', () => {
  it('gives the day of a weekday, rest, or nothing when the week is not set', () => {
    const s = section(true, [1, 2, null, 1, 2, null, null]);
    expect(dayForWeekday(s, 1)).toBe(1);
    expect(dayForWeekday(s, 2)).toBe(2);
    expect(dayForWeekday(s, 3)).toBe('REST');
    expect(dayForWeekday(section(false, [null, null, null, null, null, null, null]), 1)).toBeNull();
    expect(dayForWeekday(null, 1)).toBeNull();
  });

  it('numbers the weekdays from Monday', () => {
    expect(weekdayOf(new Date('2026-10-12T12:00:00'))).toBe(1);   // Monday
    expect(weekdayOf(new Date('2026-10-11T12:00:00'))).toBe(7);   // Sunday
  });
});

describe('Recordatorios', () => {
  it('names the days in a friendly way', () => {
    expect(weekdaysLabel([1, 2, 3, 4, 5, 6, 7])).toBe('Todos los días');
    expect(weekdaysLabel([5, 4, 3, 2, 1])).toBe('De lunes a viernes');
    expect(weekdaysLabel([6, 7])).toBe('Fines de semana');
    expect(weekdaysLabel([1, 3])).toBe('L X');
  });

  it('takes the hour of a meal from its free text', () => {
    expect(hhmm('08:30')).toBe('08:30');
    expect(hhmm('8:30')).toBe('08:30');
    expect(hhmm(null)).toBeNull();
    expect(hhmm('después de entrenar')).toBeNull();
  });
});
