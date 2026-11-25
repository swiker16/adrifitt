package com.adrifit.backend.food.service;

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
import org.springframework.stereotype.Service;

/**
 * Finds each diet food in the trainer's own foods or the local food catalog (Open Food Facts data, see
 * FoodCatalog) and calculates kcal and macros for its quantity. Nothing is stored: the caller writes the macros into
 * the diet food.
 *
 * <p>The catalog has many products per food and some labels are loaded wrong, so the values are
 * chosen carefully: only products whose name starts with the searched food (or, failing that,
 * contains all its words), and of the first five of those the median of each value.
 */
@Service
public class FoodMacroService {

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

    private final FoodCatalog catalog;

    public FoodMacroService(FoodCatalog catalog) {
        this.catalog = catalog;
    }

    /** Product for each distinct name (key = the name as given, trimmed). Names without a product are absent. */
    public Map<String, Match> resolve(Collection<String> names) {
        Map<String, Match> result = new HashMap<>();
        names.stream().filter(Objects::nonNull).map(String::trim).filter(s -> !s.isEmpty()).distinct()
                .forEach(name -> lookup(name).ifPresent(m -> result.put(name, m)));
        return result;
    }

    /** Macros for one diet food, with the reason when they can't be calculated. */
    public Result calculate(Match match, BigDecimal quantity, String unit) {
        return calculate(match, quantity, unit, null);
    }

    /**
     * Same, with the weight of one unit given for this row (the trainer's own, e.g. a 125 g yogurt): it wins over
     * the usual one of the food, so "2 ud" can always be calculated once the trainer says what one weighs.
     */
    public Result calculate(Match match, BigDecimal quantity, String unit, BigDecimal rowUnitGrams) {
        if (match != null && rowUnitGrams != null && rowUnitGrams.signum() > 0) {
            match = new Match(match.food(), rowUnitGrams);
        }
        return calculateWith(match, quantity, unit);
    }

    private Result calculateWith(Match match, BigDecimal quantity, String unit) {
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

    /**
     * The product for a diet food name: one of the trainer's own foods called exactly like that (with or
     * without what goes in brackets), else the catalog product (or median of products).
     */
    public Optional<Match> lookup(String name) {
        FoodSearchTerms.Term term = FoodSearchTerms.forFood(name);
        Optional<FoodResponse> own = catalog.ownByName(name)
                .or(() -> name.contains("(") ? catalog.ownByName(name.replaceAll("\\([^)]*\\)", " ")) : Optional.empty());
        if (own.isPresent()) {
            FoodResponse f = own.get();
            return Optional.of(new Match(f, f.unitGrams() != null ? f.unitGrams() : term.unitGrams()));
        }
        return pick(term.query(), catalog.search(term.query(), null, PAGE_SIZE)).map(f -> new Match(f, term.unitGrams()));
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
        return Optional.of(FoodResponse.catalog(null, top.get(0).name(), "Mediana de " + top.size() + " productos", null, null,
                median(top, FoodResponse::kcal), median(top, FoodResponse::protein),
                median(top, FoodResponse::carbs), median(top, FoodResponse::fat), false));
    }

    private static BigDecimal median(List<FoodResponse> products, java.util.function.Function<FoodResponse, BigDecimal> value) {
        List<BigDecimal> v = products.stream().map(value).sorted().toList();
        int n = v.size();
        BigDecimal m = n % 2 == 1 ? v.get(n / 2) : v.get(n / 2 - 1).add(v.get(n / 2)).divide(BigDecimal.valueOf(2), 2, RoundingMode.HALF_UP);
        return m.setScale(2, RoundingMode.HALF_UP);
    }

    /** Counted units ("ud", "rebanada", "pieza"…): they need the weight of one unit to become grams. */
    public static boolean isCountedUnit(String unit) {
        return COUNTED.contains(FoodSearchTerms.normalize(unit).replace(" ", ""));
    }

    private static final java.util.Set<String> COUNTED = java.util.Set.of("ud", "uds", "u", "unidad", "unidades", "pieza",
            "piezas", "caps", "capsula", "capsulas", "comprimido", "comprimidos", "rebanada", "rebanadas");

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
            default -> COUNTED.contains(u) ? unitGrams : null;
        };
        return factor == null ? null : quantity.multiply(factor);
    }
}
