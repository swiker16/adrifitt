import { ClientDashboard } from '../../../shared/models/dashboard.model';
import { weekMessage } from './week-message';

const MONDAY = '2026-10-12';

function dash(p: Partial<ClientDashboard>): ClientDashboard {
  return {
    weeklyTarget: 5,
    workoutLogsThisWeek: 0,
    activeWorkoutName: 'Rutina',
    remainingDays: [{ dayNumber: 1, dayName: 'Espalda y bíceps' }],
    restToday: false,
    nextTrainingOn: null,
    ...p,
  } as unknown as ClientDashboard;
}

const text = (m: { pre: string; day: string | null; post: string }) => m.pre + (m.day ?? '') + m.post;

describe('Panel · Tu semana', () => {
  it('on a training day, the next routine day is today', () => {
    expect(text(weekMessage(dash({}), MONDAY))).toBe('Te toca Espalda y bíceps para empezar');
    expect(text(weekMessage(dash({ workoutLogsThisWeek: 2 }), MONDAY))).toBe('Toca Espalda y bíceps · te quedan 3');
    expect(text(weekMessage(dash({ workoutLogsThisWeek: 4 }), MONDAY))).toBe('Te queda Espalda y bíceps para cerrarla');
  });

  it('on a rest day, it says so first and doesn\'t present the next day as today', () => {
    // Diet rest day, the days rotate: no date for the next one.
    const m = weekMessage(dash({ restToday: true }), MONDAY);
    expect(text(m)).toBe('Hoy descansas. Próximo entreno: Espalda y bíceps');
    expect(m.day).toBe('Espalda y bíceps');
    expect(text(m)).not.toContain('Te toca');
    // Training week: tomorrow, or a weekday.
    expect(text(weekMessage(dash({ restToday: true, nextTrainingOn: '2026-10-13' }), MONDAY)))
      .toBe('Hoy descansas. Mañana toca Espalda y bíceps');
    expect(text(weekMessage(dash({ restToday: true, nextTrainingOn: '2026-10-15' }), MONDAY)))
      .toBe('Hoy descansas. El jueves toca Espalda y bíceps');
    expect(text(weekMessage(dash({ restToday: true, workoutLogsThisWeek: 2, nextTrainingOn: '2026-10-14' }), '2026-10-13')))
      .toBe('Hoy descansas. Mañana toca Espalda y bíceps · te quedan 3');
    expect(text(weekMessage(dash({ restToday: true, workoutLogsThisWeek: 1 }), MONDAY)))
      .toBe('Hoy descansas. Próximo entreno: Espalda y bíceps · te quedan 4');
    expect(text(weekMessage(dash({ restToday: true, workoutLogsThisWeek: 4 }), MONDAY)))
      .toBe('Hoy descansas. Te queda Espalda y bíceps para cerrarla');
    expect(text(weekMessage(dash({ restToday: true, remainingDays: [] }), MONDAY)))
      .toBe('Hoy descansas. Te quedan 5 entrenos para cerrarla');
  });

  it('a finished week or no routine reads the same on any day', () => {
    expect(text(weekMessage(dash({ restToday: true, workoutLogsThisWeek: 5 }), MONDAY))).toBe('¡Semana completada! Buen trabajo.');
    expect(text(weekMessage(dash({ weeklyTarget: null, activeWorkoutName: null }), MONDAY)))
      .toBe('Tu entrenador aún no te ha asignado una rutina.');
    expect(text(weekMessage(null, MONDAY))).toBe('');
  });
});
