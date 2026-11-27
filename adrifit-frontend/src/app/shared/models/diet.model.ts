import { Recipe } from './recipe.model';
import { AssignedClient } from './library.model';

export interface DietAlternative {
  id: number;
  alternativeName: string;
  /** Brand / supermarket of the catalog product it was picked from. */
  brand?: string;
  supermarket?: string;
  quantity?: number;
  unit?: string;
  /** Weight of one unit for counted units ("ud", "rebanada"…): "2 ud" of 125 g = 250 g. */
  unitGrams?: number | null;
  /** Own kcal and macros: shown next to it, never added to the totals. */
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  notes?: string;
  orderIndex: number;
}

export interface DietFood {
  id: number;
  foodName: string;
  /** Brand / supermarket of the catalog product it was picked from. */
  brand?: string;
  supermarket?: string;
  quantity?: number;
  unit?: string;
  /** Weight of one unit for counted units ("ud", "rebanada"…): "2 ud" of 125 g = 250 g. */
  unitGrams?: number | null;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  notes?: string;
  orderIndex: number;
  alternatives: DietAlternative[];
}

export interface DietMeal {
  id: number;
  name: string;
  time?: string;
  notes?: string;
  orderIndex: number;
  foods: DietFood[];
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
  /** Recipes suggested for the meal: options, not counted in the totals. */
  recipes?: Recipe[];
}

export interface DietDay {
  id: number;
  name: string;
  dayNumber?: number;
  notes?: string;
  orderIndex: number;
  meals: DietMeal[];
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
  mealCount?: number;
  /** Target of the day (optional): kcal and grams of protein, carbs and fat. */
  targetKcal?: number | null;
  targetProteinG?: number | null;
  targetCarbsG?: number | null;
  targetFatG?: number | null;
}

export interface Diet {
  id: number;
  name: string;
  description?: string;
  objective?: string;
  active: boolean;
  trainerId?: number;
  days: DietDay[];
  totalCalories?: number;
  totalProtein?: number;
  totalCarbs?: number;
  totalFat?: number;
  dayCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface DietSummary {
  id: number;
  name: string;
  description?: string;
  objective?: string;
  active: boolean;
  dayCount: number;
  avgCalories?: number;
  createdAt: string;
  updatedAt: string;
  /** The first clients following it, newest first (at most 3). */
  assignedClients?: AssignedClient[];
  /** How many clients follow it. */
  assignedCount?: number;
}

export interface ClientDiet {
  id: number;
  clientId: number;
  dietId: number;
  dietName: string;
  dietObjective?: string;
  assignedAt: string;
  startDate?: string;
  endDate?: string;
  active: boolean;
  trainerNotes?: string;
  diet: Diet;
}

export interface CreateDietRequest {
  name: string;
  description?: string;
  objective?: string;
  days?: CreateDietDayRequest[];
}

export interface CreateDietDayRequest {
  id?: number;
  name: string;
  dayNumber?: number;
  notes?: string;
  orderIndex?: number;
  /** Target of the day (optional; whole kcal and grams). */
  targetKcal?: number;
  targetProteinG?: number;
  targetCarbsG?: number;
  targetFatG?: number;
  meals?: CreateDietMealRequest[];
}

export interface CreateDietMealRequest {
  id?: number;
  name: string;
  time?: string;
  notes?: string;
  orderIndex?: number;
  foods?: CreateDietFoodRequest[];
  /** Recipes suggested for the meal, in order. */
  recipeIds?: number[];
}

export interface CreateDietFoodRequest {
  id?: number;
  foodName: string;
  brand?: string;
  supermarket?: string;
  quantity?: number;
  unit?: string;
  /** Weight of one unit for counted units ("ud", "rebanada"…): "2 ud" of 125 g = 250 g. */
  unitGrams?: number | null;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  notes?: string;
  orderIndex?: number;
  alternatives?: CreateDietAlternativeRequest[];
}

export interface CreateDietAlternativeRequest {
  id?: number;
  alternativeName: string;
  brand?: string;
  supermarket?: string;
  quantity?: number;
  unit?: string;
  /** Weight of one unit for counted units ("ud", "rebanada"…): "2 ud" of 125 g = 250 g. */
  unitGrams?: number | null;
  calories?: number;
  proteinGrams?: number;
  carbsGrams?: number;
  fatGrams?: number;
  notes?: string;
  orderIndex?: number;
}

/** A client who follows the diet right now (GET /api/trainer/diets/{id}/clients). */
export interface DietClient {
  clientId: number;
  firstName: string;
  lastName: string;
  /** yyyy-MM-dd */
  startDate?: string;
  assignedAt: string;
}

/** The active diet of a client, without the diet itself (GET /api/trainer/diets/active-assignments). */
export interface ActiveDietAssignment {
  clientId: number;
  dietId: number;
  dietName: string;
  /** yyyy-MM-dd */
  startDate?: string;
}

export interface AssignDietRequest {
  dietId: number;
  startDate?: string;
  trainerNotes?: string;
}

/** The client's own log of a date: meals marked as done and foods swapped (by ids of the active diet). */
export interface DietLog {
  date: string;
  meals: { mealId: number; doneAt: string }[];
  swaps: { foodId: number; alternativeId: number }[];
}

/** Either a meal (mealId + done) or a food (foodId + alternativeId; null = the original back). */
export interface UpdateDietLogRequest {
  date: string;
  mealId?: number;
  done?: boolean;
  foodId?: number;
  alternativeId?: number | null;
}

/** For the trainer: a date with something logged. The ids are null once the diet was edited. */
export interface DietLogDay {
  date: string;
  mealsDone: number;
  /** Meals of that day of the diet (null when unknown). */
  dayMealCount: number | null;
  meals: { mealId: number | null; mealName: string; dayName?: string; doneAt: string }[];
  swaps: { foodId: number | null; foodName: string; alternativeId: number | null; alternativeName: string }[];
}

/** Result of filling a diet's macros (foods and alternatives) from the food catalog. */
export interface DietMacrosResult {
  diet: Diet;
  calculated: number;
  total: number;
  missing: string[];
}
