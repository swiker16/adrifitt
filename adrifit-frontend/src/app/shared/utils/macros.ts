/**
 * Nutrients per 100 g of a food (from the food catalog, or deduced from a row that already has macros) and,
 * when known, the weight of one unit so "ud" can be converted.
 */
export interface Per100 { kcal: number; protein: number; carbs: number; fat: number; unitGrams?: number | null; }
export interface Macros { calories: number; protein: number; carbs: number; fat: number; }

const COUNTED = ['ud', 'uds', 'u', 'unidad', 'unidades', 'pieza', 'piezas', 'caps', 'capsula', 'capsulas', 'comprimido', 'comprimidos', 'rebanada', 'rebanadas'];

function normUnit(unit: string | null | undefined): string {
  return (unit ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\./g, '').trim();
}

/** Counted units ("ud", "rebanada", "pieza"…): they need the weight of one unit (same list as the backend). */
export function isCountedUnit(unit: string | null | undefined): boolean {
  return COUNTED.includes(normUnit(unit));
}

/**
 * Weight of one unit read from a package size, when the package is one unit or a pack of equal units:
 * "125 g" → 125, "4 x 125 g" → 125, "6 uds de 60 g" → 60. Big packages ("1 kg", "500 g" of rice) are not
 * one portion: null. Only a suggestion: the trainer can change it.
 */
export function unitGramsFromPackage(quantity: string | null | undefined): number | null {
  const q = (quantity ?? '').toLowerCase().replace(',', '.');
  const pack = q.match(/(\d+)\s*(?:x|×|uds?\.?\s*de|unidades\s*de)\s*(\d+(?:\.\d+)?)\s*(g|ml)\b/);
  if (pack) return +pack[2] > 0 && +pack[2] <= 1000 ? +pack[2] : null;
  const single = q.match(/^\s*(\d+(?:\.\d+)?)\s*(g|ml)\s*$/);
  return single && +single[1] > 0 && +single[1] <= 300 ? +single[1] : null;
}

/** Grams for a quantity, or null when the unit can't be converted ("ud" needs the unit weight). */
export function toGrams(quantity: number | null | undefined, unit: string | null | undefined, unitGrams?: number | null): number | null {
  if (quantity == null || !(quantity > 0)) return null;
  const u = normUnit(unit);
  const factor: Record<string, number> = {
    '': 1, g: 1, gr: 1, grs: 1, gramo: 1, gramos: 1, ml: 1, mililitros: 1,
    kg: 1000, kilo: 1000, kilos: 1000, l: 1000, litro: 1000, litros: 1000, cl: 10,
    cda: 15, cucharada: 15, cucharadas: 15, cdta: 5, cucharadita: 5, cucharaditas: 5,
    scoop: 30, scoops: 30, cacito: 30, cacitos: 30,
  };
  if (u in factor) return quantity * factor[u];
  return COUNTED.includes(u) && unitGrams ? quantity * unitGrams : null;
}

export function calculateMacros(food: Per100, quantity: number | null | undefined, unit: string | null | undefined): Macros | null {
  const grams = toGrams(quantity, unit, food.unitGrams);
  if (grams == null) return null;
  const r = grams / 100;
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return { calories: Math.round(food.kcal * r), protein: round1(food.protein * r), carbs: round1(food.carbs * r), fat: round1(food.fat * r) };
}

/** Values per 100 g deduced from a saved row, so changing its quantity keeps the macros in proportion. */
export function per100From(m: Partial<Macros>, quantity: number | null | undefined, unit: string | null | undefined,
                           unitGrams?: number | null): Per100 | null {
  const grams = toGrams(quantity, unit, unitGrams);
  if (grams == null || !(m.calories || m.protein || m.carbs || m.fat)) return null;
  const k = 100 / grams;
  return { kcal: (m.calories ?? 0) * k, protein: (m.protein ?? 0) * k, carbs: (m.carbs ?? 0) * k, fat: (m.fat ?? 0) * k, unitGrams: unitGrams ?? null };
}

/** "2 ud (250 g)", "100 g": a quantity as the client and the trainer read it (counted units with their weight). */
export function quantityText(quantity: number | null | undefined, unit: string | null | undefined, unitGrams?: number | null): string {
  if (quantity == null) return unit?.trim() ?? '';
  const n = (x: number, d = 1) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d }).format(x);
  const base = `${n(Number(quantity))}${unit?.trim() ? ' ' + unit.trim() : ''}`;
  return unitGrams && isCountedUnit(unit) ? `${base} (${n(Number(quantity) * Number(unitGrams), 0)} g)` : base;
}
