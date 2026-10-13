package com.adrifit.backend.food.catalog;

import com.adrifit.backend.food.service.FoodSearchTerms;
import java.io.IOException;
import java.io.Reader;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The food catalog file format, shared by the import (V17) and the public download: UTF-8 with BOM,
 * {@code ;} separator, RFC 4180 quotes ({@code ""} inside a quoted field), decimal comma, values per
 * 100 g. Columns: {@link #HEADER}; the raw Open Food Facts export also has {@code codigo_barras},
 * which is ignored. Plain Java (no Spring): it also runs inside a Flyway migration.
 */
public final class FoodCsv {

    public static final List<String> HEADER = List.of("nombre", "marca", "supermercado", "cantidad", "kcal_100g",
            "proteinas_100g", "carbohidratos_100g", "grasas_100g", "revisar");
    public static final char SEPARATOR = ';';
    public static final char BOM = '﻿';

    /** Column sizes of food_products. */
    static final int NAME_MAX = 400;
    static final int TEXT_MAX = 200;
    static final int SEARCH_MAX = 1000;
    static final int KEYS_MAX = 400;
    static final BigDecimal KCAL_MAX = new BigDecimal("99999.99");
    static final BigDecimal MACRO_MAX = new BigDecimal("9999.99");

    private static final Pattern WHITESPACE = Pattern.compile("(?U)\\s+");
    private static final Pattern ENTITY = Pattern.compile("&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});");
    /** The few entities browsers also accept without the semicolon (e.g. {@code &quot} at the end of a name). */
    private static final Pattern LEGACY_ENTITY = Pattern.compile("&(quot|amp|lt|gt)(?![A-Za-z0-9;])");
    private static final Pattern NOT_ALNUM = Pattern.compile("[^\\p{L}\\p{N}]+");
    private static final Map<String, String> ENTITIES = entities();

    /** One product of the file, already cleaned and validated. */
    public record Product(String name, String brand, String supermarket, String quantity, BigDecimal kcal,
                          BigDecimal protein, BigDecimal carbs, BigDecimal fat, boolean needsReview) {

        /** What the search looks in: name, brand and supermarket without accents (see FoodSearchTerms.normalize). */
        public String searchText() {
            return clip(FoodSearchTerms.normalize(String.join(" ", name, nz(brand), nz(supermarket))), SEARCH_MAX);
        }

        /** {@code |mercadona|el corte ingles|}: one key per chain, so a filter matches {@code %|key|%}. */
        public String supermarketKeys() {
            return FoodCsv.supermarketKeys(supermarket);
        }

        /** Same product = same name, brand and supermarket, whatever the accents, case or punctuation. */
        String dedupeKey() {
            return dedupeText(name) + '\u0001' + dedupeText(brand) + '\u0001' + dedupeText(supermarket);
        }
    }

    private FoodCsv() {
    }

    // ── Reading ─────────────────────────────────────────────────────────────

    /**
     * Header-driven reader: columns are found by name (any order, any case), unknown ones such as
     * {@code codigo_barras} are ignored. {@link #next()} skips the rows that can't be used (no name,
     * a missing or invalid value) and counts them in {@link #skipped()}.
     */
    public static final class ProductReader {

        private final Records records;
        private final int name;
        private final int brand;
        private final int supermarket;
        private final int quantity;
        private final int kcal;
        private final int protein;
        private final int carbs;
        private final int fat;
        private final int review;
        private int skipped;

        public ProductReader(Reader in) throws IOException {
            this.records = new Records(in);
            List<String> header = records.next();
            if (header == null) {
                throw new IllegalArgumentException("El fichero de alimentos está vacío");
            }
            List<String> cols = header.stream().map(h -> h.replace(String.valueOf(BOM), "").trim().toLowerCase(Locale.ROOT)).toList();
            this.name = required(cols, "nombre");
            this.brand = cols.indexOf("marca");
            this.supermarket = cols.indexOf("supermercado");
            this.quantity = cols.indexOf("cantidad");
            this.kcal = required(cols, "kcal_100g");
            this.protein = required(cols, "proteinas_100g");
            this.carbs = required(cols, "carbohidratos_100g");
            this.fat = required(cols, "grasas_100g");
            this.review = cols.indexOf("revisar");
        }

        private static int required(List<String> cols, String column) {
            int i = cols.indexOf(column);
            if (i < 0) {
                throw new IllegalArgumentException("Falta la columna '" + column + "' en el fichero de alimentos (columnas: " + cols + ")");
            }
            return i;
        }

        /** Next usable product, or null at the end of the file. */
        public Product next() throws IOException {
            List<String> row;
            while ((row = records.next()) != null) {
                if (row.size() == 1 && row.get(0).isBlank()) {
                    continue;
                }
                Product p = toProduct(row);
                if (p != null) {
                    return p;
                }
                skipped++;
            }
            return null;
        }

        public int skipped() {
            return skipped;
        }

        private Product toProduct(List<String> row) {
            String n = clip(cleanText(cell(row, name)), NAME_MAX);
            if (dedupeText(n).isEmpty()) {
                return null;
            }
            BigDecimal k = number(cell(row, kcal), KCAL_MAX);
            BigDecimal p = number(cell(row, protein), MACRO_MAX);
            BigDecimal c = number(cell(row, carbs), MACRO_MAX);
            BigDecimal f = number(cell(row, fat), MACRO_MAX);
            if (k == null || p == null || c == null || f == null) {
                return null;
            }
            return new Product(n, optional(row, brand), optional(row, supermarket), optional(row, quantity), k, p, c, f,
                    "si".equalsIgnoreCase(cleanText(cell(row, review))));
        }

        private static String optional(List<String> row, int index) {
            String v = clip(cleanText(cell(row, index)), TEXT_MAX);
            return v.isEmpty() ? null : v;
        }

        private static String cell(List<String> row, int index) {
            return index >= 0 && index < row.size() ? row.get(index) : null;
        }
    }

    /** RFC 4180 records with {@code ;}: quoted fields may hold separators, {@code ""} and line breaks. */
    static final class Records {

        private final Reader in;
        private int pending = -2;
        private boolean first = true;

        Records(Reader in) {
            this.in = in;
        }

        private int read() throws IOException {
            if (pending != -2) {
                int c = pending;
                pending = -2;
                return c;
            }
            int c = in.read();
            if (first) {
                first = false;
                if (c == BOM) {
                    c = in.read();
                }
            }
            return c;
        }

        /** Fields of the next record, or null at the end. */
        List<String> next() throws IOException {
            int c = read();
            if (c == -1) {
                return null;
            }
            List<String> fields = new ArrayList<>();
            StringBuilder field = new StringBuilder();
            boolean quoted = false;
            boolean wasQuoted = false;
            while (true) {
                if (c == -1) {
                    fields.add(field.toString());
                    return fields;
                }
                char ch = (char) c;
                if (quoted) {
                    if (ch == '"') {
                        int nextChar = read();
                        if (nextChar == '"') {
                            field.append('"');
                        } else {
                            quoted = false;
                            c = nextChar;
                            continue;
                        }
                    } else {
                        field.append(ch);
                    }
                } else if (ch == SEPARATOR) {
                    fields.add(field.toString());
                    field.setLength(0);
                    wasQuoted = false;
                } else if (ch == '\r' || ch == '\n') {
                    if (ch == '\r') {
                        int nextChar = read();
                        if (nextChar != '\n') {
                            pending = nextChar;
                        }
                    }
                    fields.add(field.toString());
                    return fields;
                } else if (ch == '"' && field.isEmpty() && !wasQuoted) {
                    quoted = true;
                    wasQuoted = true;
                } else {
                    // A quote in the middle of an unquoted field is just a character (lenient, like Python's csv).
                    field.append(ch);
                }
                c = read();
            }
        }
    }

    // ── Writing ─────────────────────────────────────────────────────────────

    /** One CSV line (with the line break) in this format. */
    public static String line(List<String> values) {
        return values.stream().map(FoodCsv::quote).collect(Collectors.joining(String.valueOf(SEPARATOR))) + "\r\n";
    }

    static String quote(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        boolean needs = value.indexOf(SEPARATOR) >= 0 || value.indexOf('"') >= 0 || value.indexOf('\n') >= 0
                || value.indexOf('\r') >= 0;
        return needs ? '"' + value.replace("\"", "\"\"") + '"' : value;
    }

    /** {@code 0,8}, {@code 47}: decimal comma, no trailing zeros. */
    public static String formatNumber(BigDecimal value) {
        if (value == null) {
            return "";
        }
        BigDecimal v = value.signum() == 0 ? BigDecimal.ZERO : value.stripTrailingZeros();
        return v.toPlainString().replace('.', ',');
    }

    // ── Cleaning ────────────────────────────────────────────────────────────

    /** HTML entities decoded ({@code &quot;} → {@code "}), whitespace collapsed to single spaces, trimmed. */
    public static String cleanText(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        return WHITESPACE.matcher(decodeEntities(value)).replaceAll(" ").strip();
    }

    static String decodeEntities(String value) {
        if (value.indexOf('&') < 0) {
            return value;
        }
        Matcher m = ENTITY.matcher(value);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String ref = m.group(1);
            String decoded;
            if (ref.charAt(0) == '#') {
                boolean hex = ref.length() > 1 && (ref.charAt(1) == 'x' || ref.charAt(1) == 'X');
                int cp = Integer.parseInt(ref.substring(hex ? 2 : 1), hex ? 16 : 10);
                decoded = Character.isValidCodePoint(cp) && cp != 0 ? new String(Character.toChars(cp)) : m.group();
            } else {
                decoded = ENTITIES.getOrDefault(ref, m.group());
            }
            m.appendReplacement(sb, Matcher.quoteReplacement(decoded));
        }
        m.appendTail(sb);
        Matcher legacy = LEGACY_ENTITY.matcher(sb);
        return legacy.replaceAll(r -> Matcher.quoteReplacement(ENTITIES.get(r.group(1))));
    }

    /** Decimal comma or point; null when empty, not a number, negative or over {@code max}. Two decimals. */
    static BigDecimal number(String value, BigDecimal max) {
        String v = value == null ? "" : value.strip().replace(',', '.');
        if (v.isEmpty()) {
            return null;
        }
        try {
            BigDecimal n = new BigDecimal(v).setScale(2, RoundingMode.HALF_UP);
            return n.signum() < 0 || n.compareTo(max) > 0 ? null : n;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** {@code "Consum, Alcampo"} → {@code |consum|alcampo|}; null without a supermarket. */
    public static String supermarketKeys(String supermarket) {
        if (supermarket == null) {
            return null;
        }
        List<String> keys = Arrays.stream(supermarket.split(",")).map(FoodSearchTerms::normalize)
                .filter(k -> !k.isEmpty()).distinct().toList();
        return keys.isEmpty() ? null : clip("|" + String.join("|", keys) + "|", KEYS_MAX);
    }

    /** Accent, case and punctuation insensitive; letters of any script are kept. */
    static String dedupeText(String value) {
        if (value == null) {
            return "";
        }
        String n = Normalizer.normalize(value, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT);
        return NOT_ALNUM.matcher(n).replaceAll(" ").strip();
    }

    /** At most {@code max} chars, never cutting a character in two. */
    static String clip(String value, int max) {
        if (value == null || value.length() <= max) {
            return value;
        }
        int end = Character.isHighSurrogate(value.charAt(max - 1)) ? max - 1 : max;
        return value.substring(0, end).strip();
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private static Map<String, String> entities() {
        Map<String, String> m = new HashMap<>();
        String[][] fixed = {{"quot", "\""}, {"amp", "&"}, {"lt", "<"}, {"gt", ">"}, {"apos", "'"}, {"nbsp", " "},
                {"deg", "°"}, {"copy", "©"}, {"reg", "®"}, {"trade", "™"}, {"euro", "€"}, {"middot", "·"},
                {"ordm", "º"}, {"ordf", "ª"}, {"iexcl", "¡"}, {"iquest", "¿"}, {"laquo", "«"}, {"raquo", "»"},
                {"ndash", "–"}, {"mdash", "—"}, {"lsquo", "‘"}, {"rsquo", "’"}, {"ldquo", "“"}, {"rdquo", "”"},
                {"hellip", "…"}, {"bull", "•"}, {"frac12", "½"}, {"frac14", "¼"}, {"frac34", "¾"}, {"micro", "µ"},
                {"times", "×"}, {"divide", "÷"}, {"szlig", "ß"}, {"aelig", "æ"}, {"AElig", "Æ"}, {"oslash", "ø"},
                {"Oslash", "Ø"}, {"oelig", "œ"}, {"OElig", "Œ"}};
        for (String[] e : fixed) {
            m.put(e[0], e[1]);
        }
        // Accented letters: &aacute; &Ntilde; &uuml; &ccedil; &agrave; ...
        String[][] marks = {{"acute", "́"}, {"grave", "̀"}, {"circ", "̂"}, {"uml", "̈"},
                {"tilde", "̃"}, {"cedil", "̧"}, {"ring", "̊"}};
        for (String[] mark : marks) {
            for (char base : "aeiouyncAEIOUYNC".toCharArray()) {
                String composed = Normalizer.normalize(base + mark[1], Normalizer.Form.NFC);
                if (composed.length() == 1) {
                    m.put(base + mark[0], composed);
                }
            }
        }
        return Map.copyOf(m);
    }
}
