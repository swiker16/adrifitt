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
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The food catalog as a downloadable file. It is a database derived from Open Food Facts, so the ODbL
 * asks to offer it, free and under the same licence, to everyone who uses the app: a zip with the CSV
 * (same format as the file it was imported from, {@link FoodCsv}) and a LEEME.txt with the licence,
 * the source and the changes made (ODbL 4.2: the licence goes with the database). Built once from the
 * table and kept in memory (a few MB): the catalog only changes at startup.
 */
@Service
public class FoodDataset {

    public static final String FILE_NAME = "alimentos-open-food-facts-es.zip";
    static final String CSV_ENTRY = "alimentos_espana.csv";
    static final String README_ENTRY = "LEEME.txt";
    public static final String LICENSE_ID = "ODbL-1.0";
    /** Date of the Open Food Facts export shipped in the jar (tools/foods/README.md). */
    static final String SHIPPED_DATA_DATE = "2026-10-07";
    private static final int PAGE = 5000;

    private final JdbcTemplate jdbc;
    private final FoodCatalog catalog;
    private final String dataDate;
    private volatile byte[] zip;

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

    /** The whole catalog, ordered by id, as CSV inside a zip with its licence notice. */
    public byte[] zip() {
        byte[] cached = zip;
        if (cached == null) {
            synchronized (this) {
                cached = zip;
                if (cached == null) {
                    cached = build();
                    zip = cached;
                }
            }
        }
        return cached;
    }

    private byte[] build() {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream(4 << 20);
        try (ZipOutputStream zipOut = new ZipOutputStream(bytes, StandardCharsets.UTF_8);
             Writer out = new OutputStreamWriter(zipOut, StandardCharsets.UTF_8)) {
            zipOut.putNextEntry(new ZipEntry(README_ENTRY));
            out.write(readme());
            out.flush();
            zipOut.closeEntry();
            zipOut.putNextEntry(new ZipEntry(CSV_ENTRY));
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
            out.flush();
            zipOut.closeEntry();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return bytes.toByteArray();
    }

    /** Licence, source and changes, in the zip next to the CSV (Windows line breaks: opened with Notepad). */
    private String readme() {
        return String.join("\r\n",
                "Alimentos vendidos en España - extracto adaptado de Open Food Facts",
                "",
                "Contiene información de Open Food Facts (https://openfoodfacts.org), que se pone a disposición",
                "aquí bajo la Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/",
                "Los contenidos individuales están bajo la Database Contents License (DbCL) 1.0:",
                "https://opendatacommons.org/licenses/dbcl/1-0/",
                "Puedes usar, compartir y adaptar esta base de datos bajo la misma licencia ODbL.",
                "",
                "Fecha de los datos de origen: " + dataDate + ". Productos: " + catalog.count() + ".",
                "",
                "Cambios respecto a Open Food Facts: solo productos vendidos en España; sin códigos de barras;",
                "entidades HTML decodificadas y espacios normalizados; descartadas las filas sin nombre o sin",
                "alguno de los valores; eliminados los duplicados (nombre + marca + supermercado, sin distinguir",
                "mayúsculas, acentos ni signos), conservando la fila sin «revisar» si la hay.",
                "",
                CSV_ENTRY + ": UTF-8 con BOM, separador «;», coma decimal, valores por 100 g. La columna «revisar»",
                "vale «si» cuando las kcal no cuadran con los macros.",
                "",
                "Los datos los aportan voluntarios y pueden contener errores u omisiones: los valores son",
                "orientativos. Open Food Facts no avala ni patrocina AdriFitt.",
                "");
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
