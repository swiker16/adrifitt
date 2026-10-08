package com.adrifit.backend.food.catalog;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.zip.GZIPInputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Loads the food catalog file ({@link FoodCsv}) into {@code food_products}. Plain JDBC, no Spring:
 * it runs inside the V17 Flyway migration, before the application starts.
 *
 * <p>The location is {@code classpath:...}, {@code file:...} or a plain path, gzipped or not, or
 * {@code none} to load nothing. Nothing happens when the table already has the Open Food Facts rows,
 * so it can run again safely. The file is read twice to drop duplicates (same name, brand and
 * supermarket) without keeping it in memory: the first pass notes which products have a row whose
 * kcal match the macros, the second inserts, per product, that row (or else the first one).
 */
public final class FoodCsvImporter {

    public static final String SOURCE = "OFF";
    public static final String NONE = "none";

    private static final Logger log = LoggerFactory.getLogger(FoodCsvImporter.class);
    private static final int ROWS_PER_INSERT = 250;
    private static final String COLUMNS = "name, brand, supermarket, quantity, kcal, protein, carbs, fat, needs_review, "
            + "source, search_text, supermarket_keys";
    private static final int PARAMS = 12;

    /** Opens the file from the start (it is read twice). */
    @FunctionalInterface
    public interface Source {
        Reader open() throws IOException;
    }

    /** What {@link #forEachProduct} hands over, one product at a time. */
    @FunctionalInterface
    public interface Sink {
        void accept(FoodCsv.Product product) throws SQLException;
    }

    public record Stats(int imported, int skipped, int duplicates) {
    }

    private FoodCsvImporter() {
    }

    /** Imports the file unless the catalog is already there. Returns the products inserted (0 if skipped). */
    public static int importInto(Connection connection, String location) throws SQLException, IOException {
        String where = location == null ? "" : location.strip();
        if (where.isEmpty() || NONE.equalsIgnoreCase(where)) {
            log.info("Food catalog: no file configured (foodsCsv = '{}'), nothing imported", where);
            return 0;
        }
        if (alreadyImported(connection)) {
            log.info("Food catalog: already imported, nothing to do");
            return 0;
        }
        long start = System.nanoTime();
        Stats stats;
        try (Inserter inserter = new Inserter(connection)) {
            stats = forEachProduct(() -> open(where), inserter::add);
            inserter.flush();
        }
        log.info("Food catalog: {} products imported from {} in {} ms ({} rows skipped, {} duplicates)",
                stats.imported(), where, (System.nanoTime() - start) / 1_000_000, stats.skipped(), stats.duplicates());
        return stats.imported();
    }

    /** The usable products of the file, without duplicates, in file order. */
    public static Stats forEachProduct(Source source, Sink sink) throws IOException, SQLException {
        LongSet clean = new LongSet();
        try (Reader in = source.open()) {
            FoodCsv.ProductReader reader = new FoodCsv.ProductReader(in);
            for (FoodCsv.Product p; (p = reader.next()) != null; ) {
                if (!p.needsReview()) {
                    clean.add(hash(p.dedupeKey()));
                }
            }
        }
        LongSet done = new LongSet();
        int imported = 0;
        int duplicates = 0;
        int skipped;
        try (Reader in = source.open()) {
            FoodCsv.ProductReader reader = new FoodCsv.ProductReader(in);
            for (FoodCsv.Product p; (p = reader.next()) != null; ) {
                long key = hash(p.dedupeKey());
                if (done.contains(key) || (p.needsReview() && clean.contains(key))) {
                    duplicates++;
                    continue;
                }
                done.add(key);
                sink.accept(p);
                imported++;
            }
            skipped = reader.skipped();
        }
        return new Stats(imported, skipped, duplicates);
    }

    /** All products of a file (tests and tools; the import itself never holds them all). */
    public static List<FoodCsv.Product> readAll(Source source) throws IOException {
        List<FoodCsv.Product> all = new ArrayList<>();
        try {
            forEachProduct(source, all::add);
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
        return all;
    }

    private static boolean alreadyImported(Connection c) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("SELECT 1 FROM food_products WHERE source = ? FETCH FIRST 1 ROWS ONLY")) {
            ps.setString(1, SOURCE);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    /** UTF-8 reader of the location; gzip is detected by its first bytes, whatever the extension. */
    static Reader open(String location) throws IOException {
        InputStream raw;
        if (location.startsWith("classpath:")) {
            String path = location.substring("classpath:".length()).replaceFirst("^/+", "");
            ClassLoader loader = Thread.currentThread().getContextClassLoader();
            raw = loader == null ? null : loader.getResourceAsStream(path);
            if (raw == null) {
                raw = FoodCsvImporter.class.getClassLoader().getResourceAsStream(path);
            }
            if (raw == null) {
                throw new IOException("Food catalog not found on the classpath: " + path);
            }
        } else if (location.startsWith("file:")) {
            // file:///srv/x.csv.gz (URI), file:/srv/x.csv.gz, file:C:/x.csv or file:relative/x.csv
            String rest = location.substring("file:".length());
            Path path = rest.startsWith("//") ? Path.of(URI.create(location)) : Path.of(rest.replaceFirst("^/(?=[A-Za-z]:)", ""));
            raw = Files.newInputStream(path);
        } else {
            raw = Files.newInputStream(Path.of(location));
        }
        BufferedInputStream in = new BufferedInputStream(raw, 1 << 16);
        in.mark(2);
        int b1 = in.read();
        int b2 = in.read();
        in.reset();
        InputStream data = b1 == 0x1f && b2 == 0x8b ? new GZIPInputStream(in, 1 << 16) : in;
        return new BufferedReader(new InputStreamReader(data, StandardCharsets.UTF_8), 1 << 16);
    }

    /** 64-bit hash of a de-duplication key (FNV-1a + a final mix): collisions are practically impossible. */
    static long hash(String key) {
        long h = 0xcbf29ce484222325L;
        for (int i = 0; i < key.length(); i++) {
            h ^= key.charAt(i);
            h *= 0x100000001b3L;
        }
        h ^= h >>> 33;
        h *= 0xff51afd7ed558ccdL;
        h ^= h >>> 33;
        h *= 0xc4ceb9fe1a85ec53L;
        h ^= h >>> 33;
        return h;
    }

    /** Multi-row INSERTs of {@value #ROWS_PER_INSERT} products (PostgreSQL and H2). */
    private static final class Inserter implements AutoCloseable {

        private final Connection connection;
        private final PreparedStatement full;
        private final List<FoodCsv.Product> pending = new ArrayList<>(ROWS_PER_INSERT);

        Inserter(Connection connection) throws SQLException {
            this.connection = connection;
            this.full = connection.prepareStatement(sql(ROWS_PER_INSERT));
        }

        void add(FoodCsv.Product p) throws SQLException {
            pending.add(p);
            if (pending.size() == ROWS_PER_INSERT) {
                execute(full);
            }
        }

        void flush() throws SQLException {
            if (pending.isEmpty()) {
                return;
            }
            try (PreparedStatement rest = connection.prepareStatement(sql(pending.size()))) {
                execute(rest);
            }
        }

        private void execute(PreparedStatement ps) throws SQLException {
            int i = 1;
            for (FoodCsv.Product p : pending) {
                ps.setString(i++, p.name());
                text(ps, i++, p.brand());
                text(ps, i++, p.supermarket());
                text(ps, i++, p.quantity());
                ps.setBigDecimal(i++, p.kcal());
                ps.setBigDecimal(i++, p.protein());
                ps.setBigDecimal(i++, p.carbs());
                ps.setBigDecimal(i++, p.fat());
                ps.setBoolean(i++, p.needsReview());
                ps.setString(i++, SOURCE);
                ps.setString(i++, p.searchText());
                text(ps, i++, p.supermarketKeys());
            }
            ps.executeUpdate();
            pending.clear();
        }

        private static void text(PreparedStatement ps, int index, String value) throws SQLException {
            if (value == null) {
                ps.setNull(index, Types.VARCHAR);
            } else {
                ps.setString(index, value);
            }
        }

        private static String sql(int rows) {
            String one = "(" + String.join(", ", Collections.nCopies(PARAMS, "?")) + ")";
            return "INSERT INTO food_products (" + COLUMNS + ") VALUES " + String.join(", ", Collections.nCopies(rows, one));
        }

        @Override
        public void close() throws SQLException {
            full.close();
        }
    }

    /** Open-addressing set of longs: a few MB for the whole catalog instead of a HashSet of boxed keys. */
    static final class LongSet {

        private static final long EMPTY = 0L;
        private long[] table = new long[1 << 12];
        private boolean hasZero;
        private int size;

        boolean contains(long v) {
            if (v == EMPTY) {
                return hasZero;
            }
            int mask = table.length - 1;
            for (int i = (int) (v ^ (v >>> 32)) & mask; ; i = (i + 1) & mask) {
                if (table[i] == EMPTY) {
                    return false;
                }
                if (table[i] == v) {
                    return true;
                }
            }
        }

        void add(long v) {
            if (v == EMPTY) {
                hasZero = true;
                return;
            }
            if ((size + 1) * 2 > table.length) {
                long[] old = table;
                table = new long[old.length * 2];
                size = 0;
                Arrays.stream(old).filter(x -> x != EMPTY).forEach(this::insert);
            }
            insert(v);
        }

        private void insert(long v) {
            int mask = table.length - 1;
            for (int i = (int) (v ^ (v >>> 32)) & mask; ; i = (i + 1) & mask) {
                if (table[i] == EMPTY) {
                    table[i] = v;
                    size++;
                    return;
                }
                if (table[i] == v) {
                    return;
                }
            }
        }
    }
}
