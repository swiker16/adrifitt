package com.adrifit.backend.food.service;

import com.adrifit.backend.food.domain.Food;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Optional;

/**
 * Converts a quantity + unit of a food into grams and the macros for that amount. The diet form
 * (frontend, shared/utils/macros.ts) applies the same rules, so what the trainer sees while typing
 * is what the API calculates.
 */
public final class MacroCalculator {

    public record Macros(BigDecimal grams, BigDecimal calories, BigDecimal protein, BigDecimal carbs, BigDecimal fat) {
    }

    private MacroCalculator() {
    }

    /**
     * Grams for {@code quantity} {@code unit} of the food, or empty when the unit can't be converted
     * (e.g. "ud" for a food without unit weight, or an unknown unit).
     */
    public static Optional<BigDecimal> toGrams(Food food, BigDecimal quantity, String unit) {
        if (quantity == null || quantity.signum() <= 0) {
            return Optional.empty();
        }
        BigDecimal factor = gramsPerUnit(food, FoodNames.normalize(unit).replace(".", ""));
        if (factor == null || factor.signum() <= 0) {
            return Optional.empty();
        }
        return Optional.of(quantity.multiply(factor));
    }

    public static Optional<Macros> calculate(Food food, BigDecimal quantity, String unit) {
        return toGrams(food, quantity, unit).map(grams -> {
            BigDecimal ratio = grams.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP);
            return new Macros(
                    grams.setScale(1, RoundingMode.HALF_UP),
                    food.getKcal().multiply(ratio).setScale(0, RoundingMode.HALF_UP),
                    food.getProtein().multiply(ratio).setScale(1, RoundingMode.HALF_UP),
                    food.getCarbs().multiply(ratio).setScale(1, RoundingMode.HALF_UP),
                    food.getFat().multiply(ratio).setScale(1, RoundingMode.HALF_UP));
        });
    }

    private static BigDecimal gramsPerUnit(Food food, String unit) {
        return switch (unit) {
            case "", "g", "gr", "grs", "gramo", "gramos", "ml", "mililitros" -> BigDecimal.ONE;
            case "kg", "kilo", "kilos", "l", "litro", "litros" -> BigDecimal.valueOf(1000);
            case "cl" -> BigDecimal.TEN;
            case "ud", "uds", "u", "unidad", "unidades", "pieza", "piezas", "caps", "capsula", "capsulas",
                 "comprimido", "comprimidos", "loncha", "lonchas", "rebanada", "rebanadas" -> food.getUnitGrams();
            case "cda", "cucharada", "cucharadas" -> BigDecimal.valueOf(15);
            case "cdta", "cucharadita", "cucharaditas" -> BigDecimal.valueOf(5);
            case "scoop", "scoops", "cacito", "cacitos" -> BigDecimal.valueOf(30);
            default -> null;
        };
    }
}
