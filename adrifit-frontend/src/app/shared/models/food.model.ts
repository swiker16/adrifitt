export type FoodSource = 'REFERENCE' | 'CUSTOM' | 'USDA' | 'OPEN_FOOD_FACTS';

/** External databases: USDA FoodData Central (generic foods) and Open Food Facts (supermarket products). */
export type FoodProvider = 'USDA' | 'OPEN_FOOD_FACTS';

/** Catalog food. Nutrients per 100 g (100 ml). `id` is null for external results not imported yet. */
export interface Food {
  id: number | null;
  name: string;
  brand?: string | null;
  category?: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
  unitGrams?: number | null;
  barcode?: string | null;
  source: FoodSource;
  /** Id in the external database (USDA fdcId / Open Food Facts barcode). */
  externalId?: string | null;
}

export interface FoodRequest {
  name: string;
  brand?: string | null;
  category?: string | null;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
  unitGrams?: number | null;
  barcode?: string | null;
}

export interface MacroCalcItem {
  foodId?: number | null;
  foodName?: string | null;
  quantity?: number | null;
  unit?: string | null;
}

export type MacroCalcStatus = 'OK' | 'NOT_FOUND' | 'NO_QUANTITY' | 'UNIT';

export interface MacroCalcResult {
  index: number;
  status: MacroCalcStatus;
  foodId: number | null;
  catalogName: string | null;
  grams: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  food: Food | null;
}

export interface MacroCalcResponse {
  items: MacroCalcResult[];
  calculated: number;
  totalCalories: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
}
