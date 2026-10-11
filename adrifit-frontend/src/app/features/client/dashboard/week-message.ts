import { ClientDashboard } from '../../../shared/models/dashboard.model';

const DAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** Text under "3 de 4 entrenos": `pre`, the routine day in bold, `post`. */
export interface WeekMessage {
  pre: string;
  day: string | null;
  post: string;
}

/** "Mañana", "El jueves" for the next day to train; null when unknown (the days rotate) or not this week. */
function whenText(nextOn: string | null | undefined, todayIso: string): string | null {
  if (!nextOn || nextOn <= todayIso) return null;
  const next = new Date(nextOn + 'T00:00:00');
  const today = new Date(todayIso + 'T00:00:00');
  const days = Math.round((next.getTime() - today.getTime()) / 86400000);
  if (days === 1) return 'Mañana';
  return days < 7 ? `El ${DAY_NAMES[(next.getDay() + 6) % 7]}` : null;
}

/**
 * The line of "Tu semana". On a rest day it says so first, so the next routine day doesn't read as
 * today's ("Hoy descansas. Mañana toca Espalda y bíceps").
 */
export function weekMessage(d: ClientDashboard | null, todayIso: string): WeekMessage {
  if (!d) return { pre: '', day: null, post: '' };
  const target = d.weeklyTarget;
  const done = d.workoutLogsThisWeek ?? 0;
  if (!target) {
    return {
      pre: d.activeWorkoutName ? 'Tu rutina aún no tiene ejercicios.' : 'Tu entrenador aún no te ha asignado una rutina.',
      day: null,
      post: '',
    };
  }
  if (done >= target) return { pre: '¡Semana completada! Buen trabajo.', day: null, post: '' };
  const left = target - done;
  const next = d.remainingDays?.[0]?.dayName ?? null;
  const rest = !!d.restToday;
  if (!next) {
    const leftText = left === 1 ? 'Te queda 1 entreno para cerrarla' : `Te quedan ${left} entrenos para cerrarla`;
    return { pre: rest ? `Hoy descansas. ${leftText}` : leftText, day: null, post: '' };
  }
  if (rest) {
    const when = whenText(d.nextTrainingOn, todayIso);
    if (left === 1) return { pre: 'Hoy descansas. Te queda ', day: next, post: ' para cerrarla' };
    const pre = when ? `Hoy descansas. ${when} toca ` : 'Hoy descansas. Próximo entreno: ';
    return { pre, day: next, post: done === 0 ? '' : ` · te quedan ${left}` };
  }
  if (done === 0) return { pre: 'Te toca ', day: next, post: ' para empezar' };
  if (left === 1) return { pre: 'Te queda ', day: next, post: ' para cerrarla' };
  return { pre: 'Toca ', day: next, post: ` · te quedan ${left}` };
}
