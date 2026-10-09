const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Chat header when the other person is offline: «Última vez hace 5 min», «hace 2 h», «hace 3 días» or,
 * after a week, «el 2 de octubre». Null without a date.
 */
export function lastSeenLabel(iso: string | null | undefined, now: number = Date.now()): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  const t = at.getTime();
  if (Number.isNaN(t)) return null;
  const min = Math.floor(Math.max(0, now - t) / 60_000);
  if (min < 1) return 'Última vez hace un momento';
  if (min < 60) return `Última vez hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Última vez hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `Última vez hace ${d} ${d === 1 ? 'día' : 'días'}`;
  return `Última vez el ${at.getDate()} de ${MONTHS[at.getMonth()]}`;
}
