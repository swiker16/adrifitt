package com.adrifit.backend.food.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.OutputStream;
import java.io.Reader;
import java.io.StringReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.GZIPOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Parsing and cleaning of the food catalog file, without database. */
class FoodCsvTest {

    private static final String RAW_HEADER = "codigo_barras;nombre;marca;supermercado;cantidad;kcal_100g;proteinas_100g;"
            + "carbohidratos_100g;grasas_100g;revisar";

    @Test
    void records_followRfc4180_withSemicolons() throws IOException {
        FoodCsv.Records r = new FoodCsv.Records(new StringReader(
                "﻿a;\"b;c\";\"say \"\"hi\"\"\"\r\n"
                        + "\"multi\r\nline\";;last\n"
                        + "x;y\r"
                        + "\"\";\"\"\"\";z\"q\n"
                        + "\n"
                        + "end"));
        assertThat(r.next()).containsExactly("a", "b;c", "say \"hi\"");
        assertThat(r.next()).containsExactly("multi\r\nline", "", "last");
        assertThat(r.next()).containsExactly("x", "y");
        assertThat(r.next()).containsExactly("", "\"", "z\"q");
        assertThat(r.next()).containsExactly("");
        assertThat(r.next()).containsExactly("end");
        assertThat(r.next()).isNull();
    }

    @Test
    void products_areFoundByColumnName_andCleaned() throws IOException {
        String csv = "﻿" + RAW_HEADER + "\r\n"
                + "8410087044101;\"&quot;Miguelitos&quot;   rellenos\r\nde crema\";Dulcesol;  ;;429;3,5;51,0;23,0;\r\n"
                // Entities end with ';', so such names come quoted in the export.
                + "1;\"Zumo &quot;Vitafit&quot;Bebida &amp; m&aacute;s &#241;am &#x41;\";;\"Consum, Alcampo\";1 l;45;0,5;10;0,1;SI\r\n";
        List<FoodCsv.Product> products = FoodCsvImporter.readAll(() -> new StringReader(csv));

        assertThat(products).hasSize(2);
        FoodCsv.Product m = products.get(0);
        assertThat(m.name()).isEqualTo("\"Miguelitos\" rellenos de crema");
        assertThat(m.brand()).isEqualTo("Dulcesol");
        assertThat(m.supermarket()).isNull();
        assertThat(m.quantity()).isNull();
        assertThat(m.kcal()).isEqualByComparingTo("429");
        assertThat(m.protein()).isEqualByComparingTo("3.5");
        assertThat(m.needsReview()).isFalse();
        assertThat(m.supermarketKeys()).isNull();
        assertThat(m.searchText()).isEqualTo("miguelitos rellenos de crema dulcesol");

        FoodCsv.Product z = products.get(1);
        assertThat(z.name()).isEqualTo("Zumo \"Vitafit\"Bebida & más ñam A");
        assertThat(z.brand()).isNull();
        assertThat(z.supermarket()).isEqualTo("Consum, Alcampo");
        assertThat(z.carbs()).isEqualByComparingTo("10");
        assertThat(z.needsReview()).isTrue();
        assertThat(z.supermarketKeys()).isEqualTo("|consum|alcampo|");
    }

    @Test
    void columnsInAnyOrder_optionalOnesMayBeMissing_requiredOnesMayNot() throws IOException {
        String csv = "GRASAS_100G;Nombre;kcal_100g;carbohidratos_100g;proteinas_100g\n1,5;Plátano;90;20;1,1\n";
        List<FoodCsv.Product> products = FoodCsvImporter.readAll(() -> new StringReader(csv));
        assertThat(products).singleElement().satisfies(p -> {
            assertThat(p.name()).isEqualTo("Plátano");
            assertThat(p.fat()).isEqualByComparingTo("1.5");
            assertThat(p.brand()).isNull();
            assertThat(p.needsReview()).isFalse();
            assertThat(p.searchText()).isEqualTo("platano");
        });
        assertThatThrownBy(() -> FoodCsvImporter.readAll(() -> new StringReader("nombre;kcal_100g\nx;1\n")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("proteinas_100g");
        assertThatThrownBy(() -> FoodCsvImporter.readAll(() -> new StringReader("")))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void unusableRows_areSkipped() throws IOException {
        String csv = RAW_HEADER + "\n"
                + "1;;Marca;;;100;1;1;1;\n"          // no name
                + "2; - ? ;Marca;;;100;1;1;1;\n"     // no letter or digit
                + "3;Sin kcal;;;;;1;1;1;\n"
                + "4;Texto;;;;cien;1;1;1;\n"
                + "5;Negativo;;;;100;-1;1;1;\n"
                + "6;Enorme;;;;100;10000;1;1;\n"
                + "7;Corta\n"                          // missing columns
                + "8;Válido;;;;100;1.5;1;1;\n";
        FoodCsv.ProductReader reader = new FoodCsv.ProductReader(new StringReader(csv));
        assertThat(reader.next().name()).isEqualTo("Válido");
        assertThat(reader.next()).isNull();
        assertThat(reader.skipped()).isEqualTo(7);
    }

    @Test
    void duplicates_keepTheCleanRow_elseTheFirst() throws Exception {
        String csv = RAW_HEADER + "\n"
                + "1;COPOS DE AVENA;Hacendado;Mercadona;;380;13;60;7;si\n"
                + "2;Copos de avena;Hacendado;Mercadona;;372;13,5;58,7;7;\n"
                + "3;Copos de Avena.;HACENDADO;mercadona;;999;1;1;1;\n"     // same product, punctuation/case
                + "4;Copos de avena;Hacendado;Lidl;;371;13;59;7;\n"         // other supermarket: kept
                + "5;Plátano;;;;95;1;20;0;si\n"
                + "6;PLATANO;;;;96;1;21;0;si\n"                            // both to review: the first
                + "7;Бабкины;;;;643;14;32;46;\n"
                + "8;Победа;;;;480;6;51;28;\n";                           // other script: not a duplicate
        List<String> kept = new ArrayList<>();
        FoodCsvImporter.Stats stats = FoodCsvImporter.forEachProduct(() -> new StringReader(csv),
                p -> kept.add(p.name() + "|" + p.supermarket() + "|" + p.kcal().stripTrailingZeros().toPlainString()));
        assertThat(kept).containsExactly("Copos de avena|Mercadona|372", "Copos de avena|Lidl|371", "Plátano|null|95",
                "Бабкины|null|643", "Победа|null|480");
        assertThat(stats.imported()).isEqualTo(5);
        assertThat(stats.duplicates()).isEqualTo(3);
        assertThat(stats.skipped()).isZero();
    }

    @Test
    void cleaning_entities_numbers_andLengths() {
        assertThat(FoodCsv.cleanText("  a \t b \n c ")).isEqualTo("a b c");
        assertThat(FoodCsv.cleanText(null)).isEmpty();
        assertThat(FoodCsv.decodeEntities("&lt;5 &gt; &deg;C &Ntilde; &uuml; &ccedil; &#39;x&#39; &unknown; &quot")).isEqualTo("<5 > °C Ñ ü ç 'x' &unknown; \"");
        assertThat(FoodCsv.decodeEntities("M&M's & Co &amp;quot;")).isEqualTo("M&M's & Co &quot;");
        assertThat(FoodCsv.number("0,8", FoodCsv.MACRO_MAX)).isEqualTo(new BigDecimal("0.80"));
        assertThat(FoodCsv.number(" 12.345 ", FoodCsv.MACRO_MAX)).isEqualTo(new BigDecimal("12.35"));
        assertThat(FoodCsv.number("", FoodCsv.MACRO_MAX)).isNull();
        assertThat(FoodCsv.number("1.234,5", FoodCsv.MACRO_MAX)).isNull();
        assertThat(FoodCsv.number("-0,1", FoodCsv.MACRO_MAX)).isNull();
        assertThat(FoodCsv.number("10000", FoodCsv.MACRO_MAX)).isNull();
        assertThat(FoodCsv.number("10000", FoodCsv.KCAL_MAX)).isEqualByComparingTo("10000");
        assertThat(FoodCsv.supermarketKeys("El Corte Inglés, bonÀrea ,, ")).isEqualTo("|el corte ingles|bonarea|");
        assertThat(FoodCsv.supermarketKeys(" , ")).isNull();
        String emoji = "a".repeat(9) + "🍎";   // 9 letters + an apple (two chars)
        assertThat(FoodCsv.clip(emoji, 10)).isEqualTo("a".repeat(9));
        assertThat(FoodCsv.clip("abc", 10)).isEqualTo("abc");
    }

    @Test
    void writing_quotesOnlyWhenNeeded_andUsesDecimalComma() {
        assertThat(FoodCsv.line(List.of("Tomate; frito", "\"Casa\"", "Consum, Alcampo", "", "a\nb")))
                .isEqualTo("\"Tomate; frito\";\"\"\"Casa\"\"\";Consum, Alcampo;;\"a\nb\"\r\n");
        assertThat(FoodCsv.formatNumber(new BigDecimal("47.00"))).isEqualTo("47");
        assertThat(FoodCsv.formatNumber(new BigDecimal("0.80"))).isEqualTo("0,8");
        assertThat(FoodCsv.formatNumber(new BigDecimal("0.00"))).isEqualTo("0");
        assertThat(FoodCsv.formatNumber(new BigDecimal("100.00"))).isEqualTo("100");
    }

    @Test
    void files_plainOrGzip_byPathOrFileUri(@TempDir Path dir) throws IOException {
        String csv = "﻿" + RAW_HEADER + "\r\n1;Arroz;Hacendado;Mercadona;1 kg;350;7;77;0,9;\r\n";
        Path plain = dir.resolve("plain.csv");
        Files.writeString(plain, csv, StandardCharsets.UTF_8);
        Path gz = dir.resolve("zipped.data");   // gzip is detected by content, not by name
        try (OutputStream out = new GZIPOutputStream(Files.newOutputStream(gz))) {
            out.write(csv.getBytes(StandardCharsets.UTF_8));
        }
        for (String location : List.of(plain.toString(), "file:" + plain.toAbsolutePath(), plain.toUri().toString(),
                gz.toString(), gz.toUri().toString())) {
            List<FoodCsv.Product> products = FoodCsvImporter.readAll(() -> FoodCsvImporter.open(location));
            assertThat(products).as(location).singleElement().extracting(FoodCsv.Product::name).isEqualTo("Arroz");
        }
        List<FoodCsv.Product> sample = FoodCsvImporter.readAll(() -> FoodCsvImporter.open("classpath:foods/test-foods.csv"));
        assertThat(sample).hasSize(21);
        assertThatThrownBy(() -> {
            try (Reader r = FoodCsvImporter.open("classpath:foods/missing.csv")) {
                r.read();
            }
        }).isInstanceOf(IOException.class);
    }

    @Test
    void longSet_holdsAnyLong() {
        FoodCsvImporter.LongSet set = new FoodCsvImporter.LongSet();
        for (long i = -50_000; i < 50_000; i++) {
            set.add(FoodCsvImporter.hash("k" + i));
        }
        set.add(0L);
        assertThat(set.contains(0L)).isTrue();
        assertThat(set.contains(FoodCsvImporter.hash("k-50000"))).isTrue();
        assertThat(set.contains(FoodCsvImporter.hash("k49999"))).isTrue();
        assertThat(set.contains(FoodCsvImporter.hash("k50000"))).isFalse();
        assertThat(FoodCsvImporter.hash("a")).isNotEqualTo(FoodCsvImporter.hash("b"));
    }
}
