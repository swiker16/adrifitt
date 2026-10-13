/** Kcal and grams of protein, carbs and fat (of the whole recipe or of one serving). */
export interface RecipeMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface RecipeIngredient {
  id: number;
  foodName: string;
  /** Brand / supermarket of the catalog product it was picked from (the client never sees them). */
  brand?: string | null;
  supermarket?: string | null;
  quantity?: number | null;
  unit?: string | null;
  /** For the quantity of the whole recipe. */
  calories?: number | null;
  proteinGrams?: number | null;
  carbsGrams?: number | null;
  fatGrams?: number | null;
  orderIndex: number;
}

export interface Recipe {
  id: number;
  name: string;
  description?: string | null;
  /** Free text: "Desayuno", "Comida", "Snack"… */
  category?: string | null;
  servings: number;
  prepMinutes?: number | null;
  steps: string[];
  /** API path fetched with the Authorization header (app-secure-img); null without photo. */
  photoUrl?: string | null;
  ingredients: RecipeIngredient[];
  total: RecipeMacros;
  perServing: RecipeMacros;
  createdAt: string;
  updatedAt: string;
}

/** A card of the library: `dietCount` = diets that suggest it in some meal. */
export interface RecipeSummary {
  id: number;
  name: string;
  description?: string | null;
  category?: string | null;
  servings: number;
  prepMinutes?: number | null;
  photoUrl?: string | null;
  ingredientCount: number;
  perServing: RecipeMacros;
  dietCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeIngredientRequest {
  foodName: string;
  brand?: string | null;
  supermarket?: string | null;
  quantity?: number | null;
  unit?: string | null;
  calories?: number | null;
  proteinGrams?: number | null;
  carbsGrams?: number | null;
  fatGrams?: number | null;
}

export interface RecipeRequest {
  name: string;
  description?: string | null;
  category?: string | null;
  servings: number;
  prepMinutes?: number | null;
  steps: string[];
  ingredients: RecipeIngredientRequest[];
}

/** Saved recipe and the ingredients whose macros the food catalog couldn't give. */
export interface RecipeSaveResult {
  recipe: Recipe;
  missingMacros: string[];
}

/** Categories offered in the editor and as library filters (the field is free text). */
export const RECIPE_CATEGORIES = ['Desayuno', 'Comida', 'Merienda', 'Cena', 'Snack', 'Postre'];
