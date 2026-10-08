package com.adrifit.backend.food.service;

import com.adrifit.backend.food.catalog.FoodCsv;
import com.adrifit.backend.food.dto.FoodDatasetInfo;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.UncheckedIOException;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.zip.GZIPOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The food catalog as a downloadable file. It is a database derived from Open Food Facts, so the ODbL
 * asks to offer it, free and under the same licence, to everyone who uses the app: same format as the
 * file it was imported from ({@link FoodCsv}), gzipped. Built once from the table and kept in memory
 * (a few MB): the catalog only changes with a migration.
 */
@Service
public class FoodDataset {

    public static final String FILE_NAME = "alimentos-open-food-facts-es.csv.gz";
    public static final String LICENSE_ID = "ODbL-1.0";
    /** Date of the Open Food Facts export shipped in the jar (tools/foods/README.md). */
    static final String SHIPPED_DATA_DATE = "2026-10-07";
    private static final int PAGE = 5000;

    private final JdbcTemplate jdbc;
    private final FoodCatalog catalog;
    private final String dataDate;
    private volatile byte[] gzip;

    public FoodDataset(JdbcTemplate jdbc, FoodCatalog catalog,
                       @Value("${adrifit.foods.data-date:" + SHIPPED_DATA_DATE + "}") String dataDate) {
        this.jdbc = jdbc;
        this.catalog = catalog;
        this.dataDate = dataDate == null || dataDate.isBlank() ? SHIPPED_DATA_DATE : dataDate.strip();
    }

    public FoodDatasetInfo info() {
        return new FoodDatasetInfo("Open Food Facts", "https://es.openfoodfacts.org", "ODbL 1.0",
                "https://opendatacommons.org/licenses/odbl/1-0/", catalog.count(), dataDate);
    }

    /** The whole catalog, ordered by id, as gzipped CSV. */
    public byte[] gzip() {
        byte[] cached = gzip;
        if (cached == null) {
            synchronized (this) {
                cached = gzip;
                if (cached == null) {
                    cached = build();
                    gzip = cached;
                }
            }
        }
        return cached;
    }

    private byte[] build() {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(4 << 20);
        try (Writer out = new OutputStreamWriter(new GZIPOutputStream(bytes, 1 << 16), StandardCharsets.UTF_8)) {
            out.write(FoodCsv.BOM);
            out.write(FoodCsv.line(FoodCsv.HEADER));
            long[] last = {0};
            int[] rows = new int[1];
            // By pages of ids: never the whole table in memory at once.
            do {
                rows[0] = 0;
                jdbc.query("SELECT id, name, brand, supermarket, quantity, kcal, protein, carbs, fat, needs_review "
                        + "FROM food_products WHERE id > ? ORDER BY id LIMIT ?", rs -> {
                    try {
                        out.write(FoodCsv.line(List.of(rs.getString("name"), nz(rs.getString("brand")),
                                nz(rs.getString("supermarket")), nz(rs.getString("quantity")),
                                FoodCsv.formatNumber(rs.getBigDecimal("kcal")), FoodCsv.formatNumber(rs.getBigDecimal("protein")),
                                FoodCsv.formatNumber(rs.getBigDecimal("carbs")), FoodCsv.formatNumber(rs.getBigDecimal("fat")),
                                rs.getBoolean("needs_review") ? "si" : "")));
                    } catch (IOException e) {
                        throw new UncheckedIOException(e);
                    }
                    last[0] = rs.getLong("id");
                    rows[0]++;
                }, last[0], PAGE);
            } while (rows[0] == PAGE);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
