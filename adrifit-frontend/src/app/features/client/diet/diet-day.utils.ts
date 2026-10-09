import { DietAlternative, DietFood, DietLog, DietMeal } from '../../../shared/models/diet.model';

/** Kcal and macros added up (zero when unknown); `known` = at least one value was there. */
export interface Totals {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  known: boolean;
}

export const NO_TOTALS: Totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, known: false };

/** What the client eats for a food today: the food itself or the alternative it was swapped for. */
export interface Eaten {
  name: string;
  brand?: string;
  supermarket?: string;
  quantity?: number;
  unit?: string;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  notes?: string;
  /** The alternative chosen today (null: the food of the plan). */
  alternative: DietAlternative | null;
}

/** The food, or the alternative chosen for it today (an alternative that no longer exists is ignored). */
export function eatenOf(food: DietFood, alternativeId: number | undefined): Eaten {
  const alt = alternativeId == null ? null : food.alternatives.find((a) => a.id === alternativeId) ?? null;
  if (!alt) {
    return {
      name: food.foodName, brand: food.brand, supermarket: food.supermarket, quantity: food.quantity, unit: food.unit,
      calories: food.calories, proteinGrams: food.proteinGrams, carbsGrams: food.carbsGrams, fatGrams: food.fatGrams,
      notes: food.notes, alternative: null,
    };
  }
  return {
    name: alt.alternativeName, brand: alt.brand, supermarket: alt.supermarket, quantity: alt.quantity, unit: alt.unit,
    calories: alt.calories, proteinGrams: alt.proteinGrams, carbsGrams: alt.carbsGrams, fatGrams: alt.fatGrams,
    notes: alt.notes, alternative: alt,
  };
}

/** Totals of a meal with today's swaps. */
export function mealTotals(meal: DietMeal, swaps: ReadonlyMap<number, number>): Totals {
  const t = { ...NO_TOTALS };
  for (const food of meal.foods) {
    const e = eatenOf(food, swaps.get(food.id));
    for (const [key, value] of [
      ['kcal', e.calories], ['protein', e.proteinGrams], ['carbs', e.carbsGrams], ['fat', e.fatGrams],
    ] as const) {
      if (value != null) {
        t[key] += Number(value);
        t.known = true;
      }
    }
  }
  return t;
}

export function addTotals(a: Totals, b: Totals): Totals {
  return {
    kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat,
    known: a.known || b.known,
  };
}

/**
 * Minutes after midnight of the time of a meal ("08:00", "8:30 - 9:00", "13.30", "14h"); null when it has
 * none ("Media mañana").
 */
export function mealMinutes(time: string | null | undefined): number | null {
  const m = /(?:^|\D)(\d{1,2})\s*(?:[:.]\s*(\d{2})|h)/i.exec(time ?? '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** The meal that is due: 'now' while its time slot is on, 'next' when it comes later. */
export interface DueMeal {
  id: number;
  when: 'now' | 'next';
}

/**
 * The meal that is due by the clock: the one whose time has come last, if it isn't done; otherwise the next
 * one not done after it. Before the first meal's time (or without times), the first one not done.
 */
export function dueMeal(meals: DietMeal[], isDone: (id: number) => boolean, nowMinutes: number): DueMeal | null {
  let current = -1;
  let currentAt = -1;
  meals.forEach((meal, i) => {
    const at = mealMinutes(meal.time);
    if (at != null && at <= nowMinutes && at >= currentAt) {
      current = i;
      currentAt = at;
    }
  });
  if (current >= 0 && !isDone(meals[current].id)) return { id: meals[current].id, when: 'now' };
  const next = meals.find((meal, i) => i > current && !isDone(meal.id));
  return next ? { id: next.id, when: 'next' } : null;
}

/**
 * Index of today's day of the diet: the days follow one another from the start date (the day it was
 * assigned without one), back to the first after the last; the first one before the start. Same rule as
 * the client panel (dietToday).
 */
export function scheduledDayIndex(startDate: string | undefined, assignedAt: string | undefined, today: string, dayCount: number): number {
  if (dayCount <= 0) return 0;
  const start = startDate ?? (assignedAt ? localIso(new Date(assignedAt)) : today);
  const elapsed = Math.round((utcDay(today) - utcDay(start)) / 86_400_000);
  return elapsed <= 0 ? 0 : elapsed % dayCount;
}

function utcDay(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function localIso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "Arroz basmati" → "arroz basmati" for the middle of a sentence; acronyms and brands ("AOVE") stay. */
export function lowerFirst(text: string): string {
  if (text.length > 1 && text[1] === text[1].toLowerCase() && text[1] !== text[1].toUpperCase()) {
    return text[0].toLowerCase() + text.slice(1);
  }
  return text;
}

/** "−12 kcal" / "+8 kcal" / "= kcal": the kcal of an alternative against the food it replaces. */
export function kcalDiff(original: number | undefined, alternative: number | undefined): { text: string; more: boolean } | null {
  if (original == null || alternative == null) return null;
  const d = Math.round(Number(alternative) - Number(original));
  if (d === 0) return { text: 'mismas kcal', more: false };
  return { text: `${d > 0 ? '+' : '−'}${Math.abs(d)} kcal`, more: d > 0 };
}

/** The log with a meal marked (or unmarked). */
export function withMeal(log: DietLog, mealId: number, done: boolean): DietLog {
  const meals = log.meals.filter((m) => m.mealId !== mealId);
  if (done) meals.push({ mealId, doneAt: new Date().toISOString() });
  return { ...log, meals };
}

/** The log with a food swapped (alternativeId null: the original back). */
export function withSwap(log: DietLog, foodId: number, alternativeId: number | null): DietLog {
  const swaps = log.swaps.filter((s) => s.foodId !== foodId);
  if (alternativeId != null) swaps.push({ foodId, alternativeId });
  return { ...log, swaps };
}
