/**
 * Nutrients per 100 g of a food (from the food catalog, or deduced from a row that already has macros) and,
 * when known, the weight of one unit so "ud" can be converted.
 */
export interface Per100 { kcal: number; protein: number; carbs: number; fat: number; unitGrams?: number | null; }
export interface Macros { calories: number; protein: number; carbs: number; fat: number; }

/** Grams for a quantity, or null when the unit can't be converted ("ud" needs the unit weight). */
export function toGrams(quantity: number | null | undefined, unit: string | null | undefined, unitGrams?: number | null): number | null {
  if (quantity == null || !(quantity > 0)) return null;
  const u = (unit ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\./g, '').trim();
  const factor: Record<string, number> = {
    '': 1, g: 1, gr: 1, grs: 1, gramo: 1, gramos: 1, ml: 1, mililitros: 1,
    kg: 1000, kilo: 1000, kilos: 1000, l: 1000, litro: 1000, litros: 1000, cl: 10,
    cda: 15, cucharada: 15, cucharadas: 15, cdta: 5, cucharadita: 5, cucharaditas: 5,
    scoop: 30, scoops: 30, cacito: 30, cacitos: 30,
  };
  if (u in factor) return quantity * factor[u];
  const units = ['ud', 'uds', 'u', 'unidad', 'unidades', 'pieza', 'piezas', 'caps', 'capsula', 'capsulas', 'comprimido', 'comprimidos', 'rebanada', 'rebanadas'];
  return units.includes(u) && unitGrams ? quantity * unitGrams : null;
}

export function calculateMacros(food: Per100, quantity: number | null | undefined, unit: string | null | undefined): Macros | null {
  const grams = toGrams(quantity, unit, food.unitGrams);
  if (grams == null) return null;
  const r = grams / 100;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return { calories: Math.round(food.kcal * r), protein: round1(food.protein * r), carbs: round1(food.carbs * r), fat: round1(food.fat * r) };
}

/** Values per 100 g deduced from a saved row, so changing its quantity keeps the macros in proportion. */
export function per100From(m: Partial<Macros>, quantity: number | null | undefined, unit: string | null | undefined): Per100 | null {
  const grams = toGrams(quantity, unit);
  if (grams == null || !(m.calories || m.protein || m.carbs || m.fat)) return null;
  const k = 100 / grams;
  return { kcal: (m.calories ?? 0) * k, protein: (m.protein ?? 0) * k, carbs: (m.carbs ?? 0) * k, fat: (m.fat ?? 0) * k };
}
