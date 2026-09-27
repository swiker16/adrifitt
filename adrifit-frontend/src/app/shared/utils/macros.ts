import { Food } from '../models/food.model';

/**
 * Same conversion as the backend (MacroCalculator.java): quantity + unit → grams → macros from
 * the values per 100 g. Returns null when the unit can't be converted (e.g. "ud" of a food
 * without unit weight).
 */
export interface Macros { grams: number; calories: number; protein: number; carbs: number; fat: number; }

export function normalizeName(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function gramsPerUnit(food: Pick<Food, 'unitGrams'>, unit: string): number | null {
  switch (unit) {
    case '': case 'g': case 'gr': case 'grs': case 'gramo': case 'gramos': case 'ml': case 'mililitros': return 1;
    case 'kg': case 'kilo': case 'kilos': case 'l': case 'litro': case 'litros': return 1000;
    case 'cl': return 10;
    case 'ud': case 'uds': case 'u': case 'unidad': case 'unidades': case 'pieza': case 'piezas':
    case 'caps': case 'capsula': case 'capsulas': case 'comprimido': case 'comprimidos':
    case 'loncha': case 'lonchas': case 'rebanada': case 'rebanadas':
      return food.unitGrams ?? null;
    case 'cda': case 'cucharada': case 'cucharadas': return 15;
    case 'cdta': case 'cucharadita': case 'cucharaditas': return 5;
    case 'scoop': case 'scoops': case 'cacito': case 'cacitos': return 30;
    default: return null;
  }
}

export function calculateMacros(food: Food, quantity: number | null | undefined, unit: string | null | undefined): Macros | null {
  if (quantity == null || !(quantity > 0)) return null;
  const factor = gramsPerUnit(food, normalizeName(unit).replace(/\./g, ''));
  if (!factor || factor <= 0) return null;
  const grams = quantity * factor;
  const r = grams / 100;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    grams: round1(grams),
    calories: Math.round(food.kcal * r),
    protein: round1(food.protein * r),
    carbs: round1(food.carbs * r),
    fat: round1(food.fat * r),
  };
}
