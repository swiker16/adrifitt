package com.adrifit.backend.food.service;

import com.adrifit.backend.common.space.SpaceContext;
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
import java.util.Optional;
import java.util.Set;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Search in the local food catalog ({@code food_products}, from Open Food Facts; see V17) and in the
 * trainer's own foods ({@code trainer_foods}, V67), which come first. Portable SQL: every word of the
 * text must appear in {@code search_text} (already without accents), and the results come in this order:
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
    private static final String OWN_COLUMNS = "id, name, brand, supermarket, quantity, kcal, protein, carbs, fat, unit_grams, replaces_food_id";
    /** Catalog products the trainer corrected (his version replaces them in his space). */
    private static final String NOT_CORRECTED =
            "id NOT IN (SELECT replaces_food_id FROM trainer_foods WHERE sandbox = ? AND replaces_food_id IS NOT NULL)";

    private final JdbcTemplate jdbc;
    private final SpaceContext space;
    private volatile Boolean trigram;
    private volatile List<SupermarketResponse> supermarkets;
    private volatile Long count;

    public FoodCatalog(JdbcTemplate jdbc, SpaceContext space) {
        this.jdbc = jdbc;
        this.space = space;
    }

    /**
     * Products for the text (at least {@value #MIN_QUERY} letters or digits, accents and case don't
     * matter), optionally only the ones seen in a supermarket chain. The trainer's own foods (library ›
     * Alimentos, of his space) come first, then the Open Food Facts products.
     */
    public List<FoodResponse> search(String text, String supermarket, int limit) {
        String q = FoodSearchTerms.normalize(text);
        if (q.length() < MIN_QUERY) {
            return List.of();
        }
        List<String> tokens = Arrays.stream(q.split(" ")).distinct().limit(MAX_TOKENS).toList();
        String chain = FoodSearchTerms.normalize(supermarket);
        int max = Math.max(1, Math.min(limit, MAX_LIMIT));
        List<FoodResponse> own = searchOwn(q, tokens, chain, max);
        if (own.size() >= max) {
            return own;
        }
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT ").append(COLUMNS).append(" FROM food_products WHERE ").append(NOT_CORRECTED).append(" AND ");
        args.add(space.trainerSpace().orElse(false));
        where(sql, args, tokens, chain);
        sql.append(" ORDER BY needs_review, ");
        nameRank(sql, args, q, tokens);
        // Products seen in a known chain first on every database; similarity only breaks ties after that
        // (search_text includes brand and chain, so on its own it would favour products without them).
        sql.append(", CASE WHEN supermarket IS NULL THEN 1 ELSE 0 END");
        if (trigram()) {
            sql.append(", similarity(search_text, ?) DESC");
            args.add(q);
        }
        sql.append(", LENGTH(name), name, id LIMIT ?");
        args.add(max - own.size());
        List<FoodResponse> catalog = jdbc.query(sql.toString(), (rs, n) -> toFood(rs), args.toArray());
        if (own.isEmpty()) {
            return catalog;
        }
        List<FoodResponse> all = new ArrayList<>(own);
        all.addAll(catalog);
        return all;
    }

    /** The trainer's own foods for the search (same words and chain rules), best name match first. */
    private List<FoodResponse> searchOwn(String q, List<String> tokens, String chain, int limit) {
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT ").append(OWN_COLUMNS).append(" FROM trainer_foods WHERE sandbox = ? AND ");
        args.add(space.trainerSpace().orElse(false));
        where(sql, args, tokens, chain);
        sql.append(" ORDER BY ");
        nameRank(sql, args, q, tokens);
        sql.append(", LENGTH(name), name, id LIMIT ?");
        args.add(limit);
        return jdbc.query(sql.toString(), (rs, n) -> toOwnFood(rs), args.toArray());
    }

    /** Which foods the inventory lists. */
    public enum Source { ALL, MINE, OFF }

    /** A page of the inventory and how many foods match in all. */
    public record InventoryPage(List<FoodResponse> items, long total, long mine, int page, int size) {
    }

    public static final int INVENTORY_MAX_SIZE = 100;

    /**
     * Library › Alimentos: the trainer's own foods (of his space) and the Open Food Facts products, page by
     * page. Without text, by name; with text, the same words and ranking as the search (best name
     * match first). The trainer's own foods always come before the catalog's; {@code mine} counts the
     * ones that match, whatever the source.
     */
    public InventoryPage inventory(String text, String supermarket, Source source, int page, int size) {
        String q = FoodSearchTerms.normalize(text);
        List<String> tokens = q.isEmpty() ? List.of() : Arrays.stream(q.split(" ")).distinct().limit(MAX_TOKENS).toList();
        String chain = FoodSearchTerms.normalize(supermarket);
        int pageSize = Math.max(1, Math.min(size, INVENTORY_MAX_SIZE));
        long offset = (long) Math.max(0, page) * pageSize;
        boolean sandbox = space.trainerSpace().orElse(false);

        long mine = countInventory("trainer_foods", tokens, chain, sandbox);
        long catalog = source == Source.MINE ? 0 : countInventory("food_products", tokens, chain, sandbox);
        long ownTotal = source == Source.OFF ? 0 : mine;
        List<FoodResponse> items = new ArrayList<>();
        if (offset < ownTotal) {
            items.addAll(inventoryRows("trainer_foods", q, tokens, chain, sandbox, offset, pageSize));
        }
        int left = pageSize - items.size();
        if (left > 0 && catalog > 0) {
            long catalogOffset = Math.max(0, offset - ownTotal);
            items.addAll(inventoryRows("food_products", q, tokens, chain, sandbox, catalogOffset, left));
        }
        return new InventoryPage(items, ownTotal + catalog, mine, Math.max(0, page), pageSize);
    }

    private long countInventory(String table, List<String> tokens, String chain, boolean sandbox) {
        List<Object> args = new ArrayList<>();
        String sql = "SELECT COUNT(*) FROM " + table + inventoryWhere(args, "trainer_foods".equals(table), tokens, chain, sandbox);
        Long n = jdbc.queryForObject(sql, Long.class, args.toArray());
        return n == null ? 0 : n;
    }

    private List<FoodResponse> inventoryRows(String table, String q, List<String> tokens, String chain, boolean sandbox,
                                             long offset, int limit) {
        boolean own = "trainer_foods".equals(table);
        List<Object> args = new ArrayList<>();
        StringBuilder sql = new StringBuilder("SELECT ").append(own ? OWN_COLUMNS : COLUMNS).append(" FROM ").append(table)
                .append(inventoryWhere(args, own, tokens, chain, sandbox)).append(" ORDER BY ");
        if (!own) {
            sql.append("needs_review, ");
        }
        if (tokens.isEmpty()) {
            // By name: PostgreSQL's collation (es/en_US) already leaves accents, case and quotes aside and
            // puts names in other alphabets after the Latin ones (search_text would lose those names).
            sql.append("name, id");
        } else {
            nameRank(sql, args, q, tokens);
            sql.append(", LENGTH(name), name, id");
        }
        sql.append(" LIMIT ? OFFSET ?");
        args.add(limit);
        args.add(offset);
        return jdbc.query(sql.toString(), (rs, n) -> own ? toOwnFood(rs) : toFood(rs), args.toArray());
    }

    /**
     * " WHERE ..." for the inventory: the trainer's space (his foods of it, or the catalog products he did
     * not correct in it), every word and the chain.
     */
    private static String inventoryWhere(List<Object> args, boolean own, List<String> tokens, String chain, boolean sandbox) {
        List<String> conditions = new ArrayList<>();
        conditions.add(own ? "sandbox = ?" : NOT_CORRECTED);
        args.add(sandbox);
        for (String token : tokens) {
            conditions.add("search_text LIKE ?");
            args.add("%" + token + "%");
        }
        if (!chain.isEmpty()) {
            conditions.add("supermarket_keys LIKE ?");
            args.add("%|" + chain + "|%");
        }
        return " WHERE " + String.join(" AND ", conditions);
    }

    /**
     * The trainer's own food (of his space) called exactly like that, accents, case and punctuation aside;
     * the most recently edited one if he wrote it twice.
     */
    public Optional<FoodResponse> ownByName(String name) {
        String key = FoodSearchTerms.normalize(name);
        if (key.isEmpty()) {
            return Optional.empty();
        }
        return jdbc.query("SELECT " + OWN_COLUMNS + " FROM trainer_foods WHERE sandbox = ? AND search_text LIKE ? "
                        + "ORDER BY updated_at DESC, id DESC",
                        (rs, n) -> toOwnFood(rs), space.trainerSpace().orElse(false), key + "%").stream()
                .filter(f -> FoodSearchTerms.normalize(f.name()).equals(key))
                .findFirst();
    }

    /** Every word in {@code search_text}, and the chain in {@code supermarket_keys} when there is one. */
    private static void where(StringBuilder sql, List<Object> args, List<String> tokens, String chain) {
        for (int i = 0; i < tokens.size(); i++) {
            sql.append(i == 0 ? "" : " AND ").append("search_text LIKE ?");
            args.add("%" + tokens.get(i) + "%");
        }
        if (!chain.isEmpty()) {
            sql.append(" AND supermarket_keys LIKE ?");
            args.add("%|" + chain + "|%");
        }
    }

    /** Name starting with the whole text, then with the first word at the start of a word, then the rest. */
    private static void nameRank(StringBuilder sql, List<Object> args, String q, List<String> tokens) {
        sql.append("CASE WHEN search_text LIKE ? THEN 0 WHEN (' ' || search_text) LIKE ? THEN 1 ELSE 2 END");
        args.add(q + "%");
        args.add("% " + tokens.get(0) + "%");
    }

    /**
     * The catalog's chains plus the ones of the trainer's own foods (a local chain may only be there),
     * alphabetically, for the search filter of the diet editor.
     */
    public List<SupermarketResponse> supermarketsWithOwn() {
        Map<String, String> spelling = new LinkedHashMap<>();
        Map<String, Long> totals = new HashMap<>();
        for (SupermarketResponse s : supermarkets()) {
            String key = FoodSearchTerms.normalize(s.name());
            spelling.put(key, s.name());
            totals.put(key, s.products());
        }
        jdbc.query("SELECT supermarket FROM trainer_foods WHERE sandbox = ? AND supermarket IS NOT NULL", rs -> {
            Set<String> seen = new LinkedHashSet<>();
            for (String part : rs.getString(1).split(",")) {
                String name = part.strip();
                String key = FoodSearchTerms.normalize(name);
                if (!key.isEmpty() && seen.add(key)) {
                    spelling.putIfAbsent(key, name);
                    totals.merge(key, 1L, Long::sum);
                }
            }
        }, space.trainerSpace().orElse(false));
        Collator spanish = Collator.getInstance(Locale.forLanguageTag("es-ES"));
        spanish.setStrength(Collator.PRIMARY);
        return spelling.entrySet().stream()
                .map(e -> new SupermarketResponse(e.getValue(), totals.get(e.getKey())))
                .sorted(Comparator.comparing(SupermarketResponse::name, spanish))
                .toList();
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

    /**
     * A catalog product, with the usual weight of one unit when its name is a food counted by units
     * (plátano, manzana, huevo, yogur…), so "1 ud" can be calculated after picking it in the diet editor.
     */
    private static FoodResponse toFood(ResultSet rs) throws SQLException {
        String name = rs.getString("name");
        return new FoodResponse(rs.getLong("id"), name, rs.getString("brand"), rs.getString("supermarket"),
                rs.getString("quantity"), rs.getBigDecimal("kcal"), rs.getBigDecimal("protein"), rs.getBigDecimal("carbs"),
                rs.getBigDecimal("fat"), rs.getBoolean("needs_review"), false, FoodSearchTerms.forFood(name).unitGrams(), null);
    }

    private static FoodResponse toOwnFood(ResultSet rs) throws SQLException {
        return new FoodResponse(rs.getLong("id"), rs.getString("name"), rs.getString("brand"), rs.getString("supermarket"),
                rs.getString("quantity"), rs.getBigDecimal("kcal"), rs.getBigDecimal("protein"), rs.getBigDecimal("carbs"),
                rs.getBigDecimal("fat"), false, true, rs.getBigDecimal("unit_grams"), (Long) rs.getObject("replaces_food_id", Long.class));
    }
}
