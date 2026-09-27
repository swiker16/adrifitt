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
 * Finds each diet food in Open Food Facts and calculates kcal and macros for its quantity. Nothing
 * is stored: the caller writes the macros into the diet food.
 *
 * <p>Open Food Facts has many products per food and some labels are loaded wrong, so the values
 * are chosen carefully: only products whose name starts with the searched food (or, failing that,
 * contains all its words), and of the first five of those the median of each value.
 */
@Service
public class FoodMacroService {

    /** Open Food Facts limits searches per minute: only two at a time. */
    private static final int PARALLEL_REQUESTS = 2;
    private static final int PAGE_SIZE = 15;
    private static final int CANDIDATES = 5;

    public enum Status { OK, NOT_FOUND, NO_QUANTITY, UNIT }

    /** The product used for a diet food name, plus the weight of one unit when known. */
    public record Match(FoodResponse food, BigDecimal unitGrams) {
    }

    public record Macros(BigDecimal calories, BigDecimal protein, BigDecimal carbs, BigDecimal fat) {
    }

    public record Result(Status status, Match match, Macros macros) {
    }

    private final OpenFoodFactsClient off;

    public FoodMacroService(OpenFoodFactsClient off) {
        this.off = off;
    }

    /**
     * Product for each distinct name (key = the name as given). Names without a product are absent.
     * If Open Food Facts itself fails the error is thrown so the trainer sees why.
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
        FoodSearchTerms.Term term = FoodSearchTerms.forFood(name);
        return pick(term.query(), off.search(term.query(), PAGE_SIZE)).map(f -> new Match(f, term.unitGrams()));
    }

    /** The product that best represents the searched food (see class comment). */
    static Optional<FoodResponse> pick(String query, List<FoodResponse> products) {
        String q = FoodSearchTerms.normalize(query);
        if (q.isEmpty()) {
            return Optional.empty();
        }
        List<String> words = Arrays.stream(q.split(" ")).filter(w -> w.length() > 1).toList();
        List<FoodResponse> startsWith = products.stream().filter(p -> {
            String n = FoodSearchTerms.normalize(p.name());
            return n.equals(q) || n.startsWith(q + " ");
        }).toList();
        List<FoodResponse> candidates = !startsWith.isEmpty() ? startsWith : products.stream().filter(p -> {
            String n = " " + FoodSearchTerms.normalize(p.name());
            return words.stream().allMatch(w -> n.contains(" " + w));
        }).toList();
        if (candidates.isEmpty()) {
            return Optional.empty();
        }
        List<FoodResponse> top = candidates.stream().limit(CANDIDATES).toList();
        if (top.size() == 1) {
            return Optional.of(top.get(0));
        }
        // Median of each value: a wrongly loaded label (or a cooked / fried variant) among the
        // first products does not move the result.
        return Optional.of(new FoodResponse(null, top.get(0).name(), "Mediana de " + top.size() + " productos",
                median(top, FoodResponse::kcal), median(top, FoodResponse::protein),
                median(top, FoodResponse::carbs), median(top, FoodResponse::fat), null));
    }

    private static BigDecimal median(List<FoodResponse> products, java.util.function.Function<FoodResponse, BigDecimal> value) {
        List<BigDecimal> v = products.stream().map(value).sorted().toList();
        int n = v.size();
        BigDecimal m = n % 2 == 1 ? v.get(n / 2) : v.get(n / 2 - 1).add(v.get(n / 2)).divide(BigDecimal.valueOf(2), 2, RoundingMode.HALF_UP);
        return m.setScale(2, RoundingMode.HALF_UP);
    }

    /** Grams for the quantity, or null when the unit can't be converted. */
    static BigDecimal toGrams(BigDecimal quantity, String unit, BigDecimal unitGrams) {
        String u = FoodSearchTerms.normalize(unit).replace(" ", "");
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
