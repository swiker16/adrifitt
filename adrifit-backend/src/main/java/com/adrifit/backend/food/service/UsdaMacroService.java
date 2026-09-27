package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.ExternalServiceException;
import com.adrifit.backend.food.dto.FoodResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import org.springframework.stereotype.Service;

/**
 * Finds each diet food in USDA FoodData Central (Spanish name → English search term) and
 * calculates kcal and macros for its quantity. Nothing is stored: the caller writes the macros
 * into the diet food.
 */
@Service
public class UsdaMacroService {

    /** USDA answers in ~0.3-1 s; a few requests at a time keeps a 50-food diet fast. */
    private static final int PARALLEL_REQUESTS = 5;

    public enum Status { OK, NOT_FOUND, NO_QUANTITY, UNIT }

    /** The USDA food used for a diet food name, plus the weight of one unit when known. */
    public record Match(FoodResponse food, BigDecimal unitGrams) {
    }

    public record Macros(BigDecimal calories, BigDecimal protein, BigDecimal carbs, BigDecimal fat) {
    }

    public record Result(Status status, Match match, Macros macros) {
    }

    private final UsdaFoodDataClient usda;

    public UsdaMacroService(UsdaFoodDataClient usda) {
        this.usda = usda;
    }

    /**
     * USDA food for each distinct name (key = the name as given). Names USDA can't match are absent.
     * If USDA itself fails (key, limit, network) the error is thrown so the trainer sees why.
     */
    public Map<String, Match> resolve(Collection<String> names) {
        List<String> distinct = names.stream().filter(Objects::nonNull).map(String::trim)
                .filter(s -> !s.isEmpty()).distinct().toList();
        Map<String, Match> result = new HashMap<>();
        if (distinct.isEmpty()) {
            return result;
        }
        Semaphore slots = new Semaphore(PARALLEL_REQUESTS);
        try (ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor()) {
            Map<String, CompletableFuture<Optional<Match>>> futures = new HashMap<>();
            for (String name : distinct) {
                futures.put(name, CompletableFuture.supplyAsync(() -> {
                    slots.acquireUninterruptibly();
                    try {
                        return lookup(name);
                    } finally {
                        slots.release();
                    }
                }, pool));
            }
            for (var e : futures.entrySet()) {
                try {
                    e.getValue().join().ifPresent(m -> result.put(e.getKey(), m));
                } catch (CompletionException ex) {
                    if (ex.getCause() instanceof ExternalServiceException ese) {
                        throw ese;
                    }
                    throw ex;
                }
            }
        }
        return result;
    }

    /** Macros for one diet food, with the reason when they can't be calculated. */
    public Result calculate(Match match, BigDecimal quantity, String unit) {
        if (match == null) {
            return new Result(Status.NOT_FOUND, null, null);
        }
        if (quantity == null || quantity.signum() <= 0) {
            return new Result(Status.NO_QUANTITY, match, null);
        }
        BigDecimal grams = toGrams(quantity, unit, match.unitGrams());
        if (grams == null) {
            return new Result(Status.UNIT, match, null);
        }
        BigDecimal r = grams.divide(BigDecimal.valueOf(100), 6, RoundingMode.HALF_UP);
        FoodResponse f = match.food();
        return new Result(Status.OK, match, new Macros(
                f.kcal().multiply(r).setScale(0, RoundingMode.HALF_UP),
                f.protein().multiply(r).setScale(1, RoundingMode.HALF_UP),
                f.carbs().multiply(r).setScale(1, RoundingMode.HALF_UP),
                f.fat().multiply(r).setScale(1, RoundingMode.HALF_UP)));
    }

    private Optional<Match> lookup(String name) {
        Optional<FoodTranslations.Entry> t = FoodTranslations.find(name);
        if (t.isPresent()) {
            return usda.search(t.get().query(), 1).stream().findFirst().map(f -> new Match(f, t.get().unitGrams()));
        }
        // No translation: the name may already be a USDA name (chosen in the form). Only accept a
        // result that contains every word of it, never a loose guess.
        List<String> words = Arrays.stream(FoodTranslations.normalize(name).split(" ")).filter(w -> w.length() > 1).toList();
        if (words.isEmpty()) {
            return Optional.empty();
        }
        return usda.search(name, 3).stream()
                .filter(f -> {
                    String d = " " + FoodTranslations.normalize(f.name()) + " ";
                    return words.stream().allMatch(w -> d.contains(" " + w + " "));
                })
                .findFirst().map(f -> new Match(f, null));
    }

    /** Grams for the quantity, or null when the unit can't be converted. */
    static BigDecimal toGrams(BigDecimal quantity, String unit, BigDecimal unitGrams) {
        String u = FoodTranslations.normalize(unit).replace(" ", "");
        BigDecimal factor = switch (u) {
            case "", "g", "gr", "grs", "gramo", "gramos", "ml", "mililitros" -> BigDecimal.ONE;
            case "kg", "kilo", "kilos", "l", "litro", "litros" -> BigDecimal.valueOf(1000);
            case "cl" -> BigDecimal.TEN;
            case "cda", "cucharada", "cucharadas" -> BigDecimal.valueOf(15);
            case "cdta", "cucharadita", "cucharaditas" -> BigDecimal.valueOf(5);
            case "scoop", "scoops", "cacito", "cacitos" -> BigDecimal.valueOf(30);
            case "ud", "uds", "u", "unidad", "unidades", "pieza", "piezas", "caps", "capsula", "capsulas",
                 "comprimido", "comprimidos", "rebanada", "rebanadas" -> unitGrams;
            default -> null;
        };
        return factor == null ? null : quantity.multiply(factor);
    }
}
