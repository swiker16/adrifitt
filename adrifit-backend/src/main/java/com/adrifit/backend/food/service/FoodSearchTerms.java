package com.adrifit.backend.food.service;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * How a diet food is searched in the food catalog (Open Food Facts data). By default the name itself
 * (without what goes in brackets); a few names need a better search term, checked against the
 * catalog (e.g. "AOVE" or "Salmón", which would return smoked salmon). Also the edible weight of one
 * unit, so quantities in "ud" / "cáps" can be converted (label values are per 100 g). Only search
 * terms and unit weights live here: kcal and macros always come from the catalog.
 *
 * <p>{@link #normalize} is also how the catalog's {@code search_text} is built (V17), so the search
 * finds "Plátano" when "platano" is typed.
 */
public final class FoodSearchTerms {

    public record Term(String query, BigDecimal unitGrams) {
    }

    private static final Map<String, String> QUERIES = new HashMap<>();
    private static final Map<String, BigDecimal> UNIT_GRAMS = new HashMap<>();

    static {
        query("aove", "aceite de oliva virgen extra");
        query("aceite de oliva", "aceite de oliva virgen extra");
        query("salmon", "salmon fresco");
        query("carne roja", "carne picada de vacuno");
        query("fiambre de pavo", "pechuga de pavo lonchas");
        query("clara de huevo", "claras de huevo");
        query("huevo", "huevos frescos");
        query("huevos", "huevos frescos");
        query("huevo talla l", "huevos frescos");
        query("huevo talla m", "huevos frescos");
        query("bebida vegetal sin azucar", "bebida de soja sin azucar");
        query("bebida vegetal", "bebida de soja sin azucar");
        query("cereales de maiz sin azucar", "copos de maiz");
        query("cereales de maiz", "copos de maiz");
        // Plain names return crisps / cooked rice first; these return the raw product.
        query("patata", "patata nueva");
        query("patatas", "patata nueva");
        query("arroz basmati", "arroz largo");
        query("pasta", "macarrones");
        query("pieza de fruta", "manzana");
        query("pieza de fruta de temporada", "manzana");
        query("fruta", "manzana");
        query("m a p", "aminoacidos esenciales");
        query("eaa", "aminoacidos esenciales");
        query("omega 3", "omega 3 capsulas");
        query("pechuga de pollo", "pechuga de pollo");

        units("huevo", 55);
        units("huevos", 55);
        units("huevo talla l", 58);
        units("huevo talla xl", 65);
        units("huevo talla m", 50);
        units("clara de huevo", 33);
        units("platano", 120);
        units("banana", 120);
        units("manzana", 170);
        units("pera", 160);
        units("naranja", 160);
        units("mandarina", 70);
        units("kiwi", 75);
        units("melocoton", 150);
        units("pieza de fruta", 150);
        units("pieza de fruta de temporada", 150);
        units("fruta", 150);
        units("yogur", 125);
        units("yogur natural", 125);
        units("yogur griego", 125);
        units("skyr", 150);
        units("tortitas de arroz", 8);
        units("rebanada de pan", 30);
        units("pan de molde", 25);
        units("datiles", 24);
        units("omega 3", 1);
    }

    /** Longest first, so "pieza de fruta de temporada" wins over "fruta". */
    private static final List<String> QUERY_KEYS = QUERIES.keySet().stream()
            .sorted(Comparator.comparingInt(String::length).reversed()).toList();
    private static final List<String> UNIT_KEYS = UNIT_GRAMS.keySet().stream()
            .sorted(Comparator.comparingInt(String::length).reversed()).toList();

    private FoodSearchTerms() {
    }

    private static void query(String name, String query) {
        QUERIES.put(normalize(name), query);
    }

    private static void units(String name, int grams) {
        UNIT_GRAMS.put(normalize(name), BigDecimal.valueOf(grams));
    }

    /** Search term and unit weight for a diet food name. */
    public static Term forFood(String foodName) {
        String n = normalize(foodName);
        String withoutBrackets = normalize(foodName == null ? "" : foodName.replaceAll("\\(.*?\\)", " "));
        String query = longestMatch(n, QUERY_KEYS).map(QUERIES::get).orElse(withoutBrackets.isEmpty() ? n : withoutBrackets);
        BigDecimal unit = longestMatch(n, UNIT_KEYS).map(UNIT_GRAMS::get).orElse(null);
        return new Term(query, unit);
    }

    private static java.util.Optional<String> longestMatch(String name, List<String> keys) {
        if (name.isEmpty()) {
            return java.util.Optional.empty();
        }
        String padded = " " + name + " ";
        return keys.stream().filter(k -> padded.contains(" " + k + " ")).findFirst();
    }

    /** Lower case, no accents, only letters/digits separated by single spaces. */
    public static String normalize(String s) {
        if (s == null) {
            return "";
        }
        String n = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        return n.replaceAll("[^a-z0-9]+", " ").trim();
    }
}
