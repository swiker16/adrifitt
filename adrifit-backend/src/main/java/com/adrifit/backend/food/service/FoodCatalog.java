package com.adrifit.backend.food.service;

import com.adrifit.backend.food.dto.FoodResponse;
import com.adrifit.backend.food.dto.SupermarketResponse;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Search in the local food catalog ({@code food_products}, from Open Food Facts; see V17). Portable
 * SQL: every word of the text must appear in {@code search_text} (already without accents), and the
 * results come in this order:
 * <ol>
 *   <li>labels whose kcal match their macros before the ones to check ({@code needs_review});</li>
 *   <li>name starting with the whole text, then with the first word at the start of a word, then the rest;</li>
 *   <li>on PostgreSQL with pg_trgm, the most similar text;</li>
 *   <li>products seen in some supermarket first, then shorter names ("Arroz" before "Arroz con leche...").</li>
 * </ol>
 */
@Service
public class FoodCatalog {

    public static final int DEFAULT_LIMIT = 12;
    public static final int MAX_LIMIT = 20;
    static final int MAX_TOKENS = 6;
    static final int MIN_QUERY = 2;
    private static final String COLUMNS = "id, name, brand, supermarket, quantity, kcal, protein, carbs, fat, needs_review";

    private final JdbcTemplate jdbc;
    private volatile Boolean trigram;
    private volatile List<SupermarketResponse> supermarkets;
    private volatile Long count;

    public FoodCatalog(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Products for the text (at least {@value #MIN_QUERY} letters or digits, accents and case don't
     * matter), optionally only the ones seen in a supermarket chain.
     */
    public List<FoodResponse> search(String text, String supermarket, int limit) {
        String q = FoodSearchTerms.normalize(text);
        if (q.length() < MIN_QUERY) {
            return List.of();
        }
        List<String> tokens = Arrays.stream(q.split(" ")).distinct().limit(MAX_TOKENS).toList();
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT ").append(COLUMNS).append(" FROM food_products WHERE ");
        for (int i = 0; i < tokens.size(); i++) {
            sql.append(i == 0 ? "" : " AND ").append("search_text LIKE ?");
            args.add("%" + tokens.get(i) + "%");
        }
        String chain = FoodSearchTerms.normalize(supermarket);
        if (!chain.isEmpty()) {
            sql.append(" AND supermarket_keys LIKE ?");
            args.add("%|" + chain + "|%");
        }
        sql.append(" ORDER BY needs_review, CASE WHEN search_text LIKE ? THEN 0 WHEN (' ' || search_text) LIKE ? THEN 1 ELSE 2 END");
        args.add(q + "%");
        args.add("% " + tokens.get(0) + "%");
        // Products seen in a known chain first on every database; similarity only breaks ties after that
        // (search_text includes brand and chain, so on its own it would favour products without them).
        sql.append(", CASE WHEN supermarket IS NULL THEN 1 ELSE 0 END");
        if (trigram()) {
            sql.append(", similarity(search_text, ?) DESC");
            args.add(q);
        }
        sql.append(", LENGTH(name), name, id LIMIT ?");
        args.add(Math.max(1, Math.min(limit, MAX_LIMIT)));
        return jdbc.query(sql.toString(), (rs, n) -> toFood(rs), args.toArray());
    }

    /**
     * Supermarket chains with how many products were seen there, alphabetically. The column can hold
     * several chains ("Consum, Alcampo"); the same chain written differently counts once, with its most
     * frequent spelling. Computed once: the catalog only changes with a migration.
     */
    public List<SupermarketResponse> supermarkets() {
        List<SupermarketResponse> cached = supermarkets;
        if (cached == null) {
            Map<String, Map<String, Long>> spellings = new LinkedHashMap<>();
            Map<String, Long> totals = new HashMap<>();
            jdbc.query("SELECT supermarket, COUNT(*) FROM food_products WHERE supermarket IS NOT NULL GROUP BY supermarket", rs -> {
                long n = rs.getLong(2);
                Set<String> seen = new LinkedHashSet<>();
                for (String part : rs.getString(1).split(",")) {
                    String name = part.strip();
                    String key = FoodSearchTerms.normalize(name);
                    if (!key.isEmpty() && seen.add(key)) {
                        spellings.computeIfAbsent(key, k -> new HashMap<>()).merge(name, n, Long::sum);
                        totals.merge(key, n, Long::sum);
                    }
                }
            });
            Collator spanish = Collator.getInstance(Locale.forLanguageTag("es-ES"));
            spanish.setStrength(Collator.PRIMARY);
            cached = spellings.entrySet().stream()
                    .map(e -> new SupermarketResponse(e.getValue().entrySet().stream()
                            .max(Map.Entry.<String, Long>comparingByValue().thenComparing(Map.Entry.comparingByKey(Comparator.reverseOrder())))
                            .orElseThrow().getKey(), totals.get(e.getKey())))
                    .sorted(Comparator.comparing(SupermarketResponse::name, spanish))
                    .toList();
            supermarkets = cached;
        }
        return cached;
    }

    /** The {@code n} chains where most products were seen, most first (ties alphabetically). */
    public List<SupermarketResponse> topSupermarkets(int n) {
        List<SupermarketResponse> all = supermarkets();
        // Stable sort of the alphabetical list: ties keep their alphabetical order.
        return all.stream()
                .sorted(Comparator.comparingLong(SupermarketResponse::products).reversed())
                .limit(Math.max(0, n))
                .toList();
    }

    /** Products in the catalog. */
    public long count() {
        Long cached = count;
        if (cached == null) {
            cached = jdbc.queryForObject("SELECT COUNT(*) FROM food_products", Long.class);
            count = cached;
        }
        return cached;
    }

    /** PostgreSQL with pg_trgm installed (checked once): similarity() then ranks the results. */
    private boolean trigram() {
        Boolean cached = trigram;
        if (cached == null) {
            boolean postgres = Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) c ->
                    "PostgreSQL".equalsIgnoreCase(c.getMetaData().getDatabaseProductName())));
            cached = postgres && jdbc.queryForObject("SELECT COUNT(*) FROM pg_extension WHERE extname = 'pg_trgm'", Long.class) > 0;
            trigram = cached;
        }
        return cached;
    }

    private static FoodResponse toFood(ResultSet rs) throws SQLException {
        return new FoodResponse(rs.getLong("id"), rs.getString("name"), rs.getString("brand"), rs.getString("supermarket"),
                rs.getString("quantity"), rs.getBigDecimal("kcal"), rs.getBigDecimal("protein"), rs.getBigDecimal("carbs"),
                rs.getBigDecimal("fat"), rs.getBoolean("needs_review"));
    }
}
