import { DietFood, DietMeal } from '../../../shared/models/diet.model';
import { dueMeal, eatenOf, kcalDiff, lowerFirst, mealMinutes, mealTotals, scheduledDayIndex, withMeal, withSwap } from './diet-day.utils';

const meal = (id: number, time?: string, foods: DietFood[] = []): DietMeal => ({ id, name: `Comida ${id}`, time, orderIndex: id, foods });
const food = (id: number, kcal?: number, alternatives: DietFood['alternatives'] = []): DietFood => ({
  id, foodName: `Alimento ${id}`, quantity: 100, unit: 'g', calories: kcal, proteinGrams: kcal ? 10 : undefined,
  carbsGrams: kcal ? 20 : undefined, fatGrams: kcal ? 5 : undefined, orderIndex: id, alternatives,
});

describe('Mi dieta · helpers', () => {
  it('reads the time of a meal', () => {
    expect(mealMinutes('08:00')).toBe(480);
    expect(mealMinutes('8:30 - 9:00')).toBe(510);
    expect(mealMinutes('13.30')).toBe(810);
    expect(mealMinutes('14h')).toBe(840);
    expect(mealMinutes('Media mañana (11:00)')).toBe(660);
    expect(mealMinutes('Media mañana')).toBeNull();
    expect(mealMinutes('25:00')).toBeNull();
    expect(mealMinutes(undefined)).toBeNull();
  });

  it('finds the meal that is due by the clock', () => {
    const meals = [meal(1, '08:00'), meal(2, '14:00'), meal(3, '18:00'), meal(4, '21:00')];
    const done = (ids: number[]) => (id: number) => ids.includes(id);
    // 14:08, breakfast done: lunch is now (like the mockup).
    expect(dueMeal(meals, done([1]), 14 * 60 + 8)).toEqual({ id: 2, when: 'now' });
    // Breakfast forgotten: still lunch, not breakfast.
    expect(dueMeal(meals, done([]), 14 * 60 + 8)).toEqual({ id: 2, when: 'now' });
    // Lunch done: the snack comes next.
    expect(dueMeal(meals, done([1, 2]), 14 * 60 + 30)).toEqual({ id: 3, when: 'next' });
    // Before breakfast: breakfast next. After dinner, all done: nothing.
    expect(dueMeal(meals, done([]), 6 * 60)).toEqual({ id: 1, when: 'next' });
    expect(dueMeal(meals, done([1, 2, 3, 4]), 23 * 60)).toBeNull();
    // Without times: the first one not done.
    expect(dueMeal([meal(5), meal(6)], done([5]), 600)).toEqual({ id: 6, when: 'next' });
  });

  it('counts the days of the diet from its start, back to the first after the last', () => {
    expect(scheduledDayIndex('2026-10-05', undefined, '2026-10-09', 3)).toBe(1);
    expect(scheduledDayIndex('2026-10-09', undefined, '2026-10-09', 2)).toBe(0);
    expect(scheduledDayIndex('2026-10-12', undefined, '2026-10-09', 2)).toBe(0);
    expect(scheduledDayIndex(undefined, '2026-10-08T10:00:00Z', '2026-10-09', 2)).toBe(1);
    expect(scheduledDayIndex('2026-03-28', undefined, '2026-03-30', 7)).toBe(2);   // across the change of time
  });

  it('adds up a meal with the food swapped for today', () => {
    const rice = food(10, 282, [{ id: 100, alternativeName: 'Patata cocida', calories: 270, proteinGrams: 6.7, carbsGrams: 60, fatGrams: 0.4, orderIndex: 0 }]);
    const lunch = meal(2, '14:00', [rice, food(11, 90), food(12)]);
    expect(mealTotals(lunch, new Map()).kcal).toBe(372);
    const swapped = mealTotals(lunch, new Map([[10, 100]]));
    expect(swapped.kcal).toBe(360);
    expect(swapped.carbs).toBeCloseTo(80, 5);
    expect(swapped.known).toBeTrue();
    expect(eatenOf(rice, 100).name).toBe('Patata cocida');
    expect(eatenOf(rice, 999).name).toBe('Alimento 10');   // an alternative that is gone: the original
    expect(mealTotals(meal(3, undefined, [food(13)]), new Map()).known).toBeFalse();
  });

  it('writes the difference of kcal and the names inside a sentence', () => {
    expect(kcalDiff(282, 270)).toEqual({ text: '−12 kcal', more: false });
    expect(kcalDiff(282, 290)).toEqual({ text: '+8 kcal', more: true });
    expect(kcalDiff(282, 282.2)?.text).toBe('mismas kcal');
    expect(kcalDiff(undefined, 270)).toBeNull();
    expect(lowerFirst('Arroz basmati')).toBe('arroz basmati');
    expect(lowerFirst('AOVE')).toBe('AOVE');
    expect(lowerFirst('Ñoquis')).toBe('ñoquis');
  });

  it('changes the log of the day', () => {
    const log = { date: '2026-10-09', meals: [{ mealId: 1, doneAt: 'x' }], swaps: [{ foodId: 5, alternativeId: 50 }] };
    expect(withMeal(log, 2, true).meals.map((m) => m.mealId)).toEqual([1, 2]);
    expect(withMeal(log, 1, false).meals).toEqual([]);
    expect(withSwap(log, 5, 51).swaps).toEqual([{ foodId: 5, alternativeId: 51 }]);
    expect(withSwap(log, 5, null).swaps).toEqual([]);
  });
});
