/** Texts shared by the trainer's recipe pages and the client's "Mi dieta". */

interface WithMeta {
  servings: number;
  prepMinutes?: number | null;
  perServing: { calories: number };
}

/** "420 kcal/ración · 15 min · 2 raciones" (only what is known). */
export function recipeMeta(r: WithMeta): string {
  const parts: string[] = [];
  if (r.perServing.calories) parts.push(`${Math.round(r.perServing.calories)} kcal/ración`);
  if (r.prepMinutes) parts.push(minutes(r.prepMinutes));
  if (r.servings > 1) parts.push(`${r.servings} raciones`);
  return parts.join(' · ');
}

/** "15 min", "1 h", "1 h 20 min". */
export function minutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** "60 g", "2 ud", "al gusto" (no quantity). */
export function amount(quantity: number | null | undefined, unit: string | null | undefined): string {
  if (quantity == null) return unit?.trim() || '';
  const q = Number.isInteger(+quantity) ? String(+quantity) : String(+quantity).replace('.', ',');
  return unit?.trim() ? `${q} ${unit.trim()}` : q;
}
