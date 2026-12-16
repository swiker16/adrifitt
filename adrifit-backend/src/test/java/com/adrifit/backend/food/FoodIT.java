package com.adrifit.backend.food;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.food.catalog.FoodCatalogLoader;
import com.adrifit.backend.food.catalog.FoodCsv;
import com.adrifit.backend.food.catalog.FoodCsvImporter;
import com.adrifit.backend.support.AbstractIntegrationTest;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Local food catalog: the V17 import of src/test/resources/foods/test-foods.csv (the raw Open Food
 * Facts format, with barcodes, entities, duplicates...), the type-ahead search, the macros taken from
 * it for diets and the public ODbL download.
 */
@SuppressWarnings("unchecked")
class FoodIT extends AbstractIntegrationTest {

    /** 25 data rows - 1 without name - 1 without kcal - 2 duplicates. */
    private static final int SAMPLE_PRODUCTS = 21;

    // ── Import ─────────────────────────────────────────────────────────────

    @Test
    void import_loadsTheSampleCleanedAndWithoutDuplicates() {
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE source = 'OFF'")).isEqualTo(SAMPLE_PRODUCTS);
        // Duplicate (same product in capitals, the first one to review): the clean row is kept.
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE search_text LIKE 'copos de avena%'")).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT kcal FROM food_products WHERE search_text LIKE 'copos de avena%'", Double.class))
                .isEqualTo(372.0);
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE name = 'Huevos frescos L'")).isEqualTo(1);
        // HTML entities decoded, quotes and separators inside quoted fields, line breaks collapsed.
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE name = '\"Miguelitos\" rellenos de crema'")).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE name = 'Tomate frito; receta \"casera\"'")).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE name = 'Leche entera'")).isEqualTo(1);
        // revisar = si → needs_review; rows without name or kcal are skipped.
        assertThat(jdbc.queryForObject("SELECT needs_review FROM food_products WHERE name = 'Galletas María'", Boolean.class)).isTrue();
        assertThat(jdbc.queryForObject("SELECT needs_review FROM food_products WHERE name = 'Galletas de avena'", Boolean.class)).isFalse();
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE name = 'Producto sin datos' OR brand = 'Marca sin producto'")).isZero();
        // Search helpers and no barcode anywhere.
        assertThat(jdbc.queryForObject("SELECT search_text FROM food_products WHERE name = 'Jamón serrano'", String.class))
                .isEqualTo("jamon serrano navidul mercadona el corte ingles");
        assertThat(jdbc.queryForObject("SELECT supermarket_keys FROM food_products WHERE name = 'Jamón serrano'", String.class))
                .isEqualTo("|mercadona|el corte ingles|");
        assertThat(jdbc.queryForObject("SELECT supermarket_keys FROM food_products WHERE name = 'Mini panettone'", String.class)).isNull();
        assertThat(count("SELECT COUNT(*) FROM information_schema.columns WHERE LOWER(table_name) = 'food_products'")).isEqualTo(13);
        assertThat(count("SELECT COUNT(*) FROM information_schema.columns WHERE LOWER(table_name) = 'food_products' "
                + "AND (LOWER(column_name) LIKE '%barra%' OR LOWER(column_name) IN ('barcode', 'code'))")).isZero();
    }

    @Autowired
    FoodCatalogLoader loader;

    @Test
    void startupLoader_reloadsAnEmptiedCatalog_withoutTouchingFlyway() {
        // A newer extract: the OFF rows are deleted and the app restarted (V17 already ran).
        jdbc.update("DELETE FROM food_products WHERE source = 'OFF'");
        loader.run(null);
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE source = 'OFF'")).isEqualTo(SAMPLE_PRODUCTS);
        // Usual startup: the catalog is there, nothing is imported twice.
        loader.run(null);
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE source = 'OFF'")).isEqualTo(SAMPLE_PRODUCTS);
    }

    @Test
    void noFoodTableIsKept() {
        assertThat(count("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) = 'foods'")).isZero();
    }

    // ── Search ─────────────────────────────────────────────────────────────

    @Test
    void search_ignoresAccentsAndCase() {
        String trainer = trainerToken();
        assertThat(names(search("platano", trainer))).containsExactly("Plátano de Canarias");
        assertThat(names(search("JAMON", trainer))).containsExactly("Jamón serrano");
        assertThat(names(search("ñoquis", trainer))).containsExactly("Ñoquis de patata");
        List<Map<String, Object>> found = search("noquis", trainer);
        assertThat(found.get(0)).containsEntry("brand", "Rana").containsEntry("supermarket", "Lidl")
                .containsEntry("quantity", "500 g").containsEntry("needsReview", false);
        assertThat(num(found.get(0), "kcal")).isEqualTo(160.0);
        assertThat(num(found.get(0), "fat")).isEqualTo(0.8);
        assertThat(found.get(0)).containsKey("id").doesNotContainKey("code");
    }

    @Test
    void search_needsEveryWord_andLooksInBrandAndSupermarket() {
        String trainer = trainerToken();
        assertThat(names(search("pollo lonchas", trainer))).containsExactly("Pechuga de pollo finas lonchas");
        assertThat(names(search("avena gullon", trainer))).containsExactly("Galletas de avena");
        assertThat(names(search("jamon corte ingles", trainer))).containsExactly("Jamón serrano");
        assertThat(search("pollo chocolate", trainer)).isEmpty();
    }

    @Test
    void search_ranksNameStart_thenWordStart_thenTheRest_andLabelsToReviewLast() {
        String trainer = trainerToken();
        // "Pollo asado" starts with it; "Pechuga de pollo..." have it at a word start; "Repollo" only inside a
        // word; the wrongly labelled "marinada" goes last whatever its rank.
        List<String> pollo = names(search("pollo", trainer));
        assertThat(pollo.get(0)).isEqualTo("Pollo asado");
        assertThat(pollo.subList(1, 4)).containsExactly("Pechuga de pollo", "Nuggets de pechuga de pollo", "Pechuga de pollo finas lonchas");
        assertThat(pollo.subList(4, 6)).containsExactly("Repollo", "Pechuga de pollo marinada");
        // Same rank: "Galletas María" is shorter but its kcal don't match its macros.
        List<Map<String, Object>> galletas = search("galletas", trainer);
        assertThat(names(galletas)).containsExactly("Galletas de avena", "Galletas María");
        assertThat(galletas.get(1)).containsEntry("needsReview", true);
    }

    @Test
    void search_bySupermarket_includesProductsSeenInSeveralChains() {
        String trainer = trainerToken();
        assertThat(names(search("jamon&supermarket=El Corte Inglés", trainer))).containsExactly("Jamón serrano");
        assertThat(names(search("jamon&supermarket=mercadona", trainer))).containsExactly("Jamón serrano");
        assertThat(search("jamon&supermarket=Lidl", trainer)).isEmpty();
        assertThat(names(search("platano&supermarket=Alcampo", trainer))).containsExactly("Plátano de Canarias");
        assertThat(names(search("pechuga&supermarket=Mercadona", trainer)))
                .containsExactly("Pechuga de pollo", "Pechuga de pollo finas lonchas");
        // Blank filter = every supermarket.
        assertThat(search("pechuga&supermarket=", trainer)).hasSize(5);
    }

    @Test
    void search_limitAndTooShortTexts() {
        String trainer = trainerToken();
        assertThat(search("pechuga&limit=2", trainer)).hasSize(2);
        assertThat(search("pechuga&limit=0", trainer)).hasSize(1);
        assertThat(search("de&limit=500", trainer)).hasSizeLessThanOrEqualTo(20);
        assertThat(search("a", trainer)).isEmpty();
        assertThat(search(" é ", trainer)).isEmpty();
        assertThat(search("%%", trainer)).isEmpty();
        assertThat(getList("/api/foods/search", trainer).getBody()).isEmpty();
    }

    @Test
    void onlyTheTrainerSearches() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(get("/api/foods/search?q=arroz", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/foods/search?q=arroz", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(get("/api/foods/supermarkets", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/foods/supermarkets", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(post("/api/foods/macros", Map.of("items", List.of()), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void supermarkets_splitChains_mergeSpellings_andCountProducts() {
        List<Map<String, Object>> list = getList("/api/foods/supermarkets", trainerToken()).getBody();
        assertThat(list).extracting(m -> m.get("name"))
                .containsExactly("Alcampo", "Carrefour", "Consum", "Dia", "El Corte Inglés", "Eroski", "Lidl", "Mercadona");
        Map<String, Integer> products = new HashMap<>();
        list.forEach(m -> products.put((String) m.get("name"), ((Number) m.get("products")).intValue()));
        // Mercadona: 6 rows written "Mercadona" + "MERCADONA" (Pollo asado), one of them with El Corte Inglés.
        assertThat(products).containsEntry("Mercadona", 7).containsEntry("El Corte Inglés", 1)
                .containsEntry("Alcampo", 2).containsEntry("Consum", 1).containsEntry("Carrefour", 3);
    }

    // ── Macros from the catalog ──────────────────────────────────────────

    @Test
    void macros_useSpanishNames_pickARepresentativeProduct_andConvertUnits() {
        List<Map<String, Object>> items = List.of(
                item("Pechuga de pollo", 150, "g"),
                item("Huevo talla L", 2, "ud"),        // 2 x 58 g
                item("Copos de avena", 70, "g"),
                item("Vegetales", null, null),
                item("Salmón", 200, "g"),
                item("Pechuga de pollo", 1, "taza"));
        var res = post("/api/foods/macros", Map.of("items", items), trainerToken());
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> r = (List<Map<String, Object>>) res.getBody().get("items");

        // Candidates named "Pechuga de pollo...": 104, 84 and the wrong 900 label → the median of each
        // value is used; "Nuggets de pechuga" does not start with the food and is left out.
        assertThat(r.get(0)).containsEntry("status", "OK");
        assertThat(((Map<String, Object>) r.get(0).get("food"))).containsEntry("brand", "Mediana de 3 productos");
        assertThat(num(r.get(0), "calories")).isEqualTo(156.0);   // 104 x 1.5
        assertThat(num(r.get(0), "protein")).isEqualTo(32.3);     // median 21.5 x 1.5
        assertThat(num(r.get(1), "calories")).isEqualTo(166.0);   // 143 x 1.16
        assertThat(num(r.get(2), "carbs")).isEqualTo(41.1);       // 58.7 x 0.7 (the clean duplicate)
        assertThat(r.get(3)).containsEntry("status", "NOT_FOUND");
        assertThat(num(r.get(4), "calories")).isEqualTo(432.0);   // "Salmón fresco"
        assertThat(r.get(5)).containsEntry("status", "UNIT");
        assertThat(res.getBody()).containsEntry("calculated", 4);
    }

    @Test
    void dietMacros_areFilledFromTheCatalog_forFoodsAndAlternatives() {
        String trainer = trainerToken();
        Map<String, Object> chicken = new HashMap<>(Map.of("foodName", "Pechuga de pollo", "quantity", 100, "unit", "g",
                "calories", 999, "orderIndex", 2));
        chicken.put("alternatives", List.of(
                Map.of("alternativeName", "Pechuga de pavo", "quantity", 100, "unit", "g"),
                Map.of("alternativeName", "Sardinas", "quantity", 200, "unit", "g"),
                Map.of("alternativeName", "Salmón", "quantity", 100, "unit", "g", "calories", 5)));
        Map<String, Object> diet = Map.of("name", "Dieta catálogo", "days", List.of(Map.of(
                "name", "Día ON", "dayNumber", 1, "orderIndex", 0,
                "meals", List.of(Map.of("name", "Comida 1", "orderIndex", 0, "foods", List.of(
                        Map.of("foodName", "Copos de avena", "quantity", 70, "unit", "g", "orderIndex", 0),
                        Map.of("foodName", "Huevo talla L", "quantity", 1, "unit", "ud", "orderIndex", 1),
                        chicken,
                        Map.of("foodName", "Algo raro", "quantity", 50, "unit", "g", "orderIndex", 3)))))));
        Long dietId = id(post("/api/trainer/diets", diet, trainer));

        var res = post("/api/trainer/diets/" + dietId + "/macros", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        // 4 foods + 3 alternatives; "Algo raro" is not in the catalog.
        assertThat(res.getBody()).containsEntry("calculated", 6).containsEntry("total", 7);
        assertThat((List<String>) res.getBody().get("missing")).containsExactly("Algo raro (no está en la base de alimentos)");
        Map<String, Object> saved = get("/api/trainer/diets/" + dietId, trainer).getBody();
        List<Map<String, Object>> foods = foodsOf(saved);
        assertThat(num(foods.get(0), "calories")).isEqualTo(260.0);   // 372 x 0.7
        assertThat(num(foods.get(1), "calories")).isEqualTo(83.0);    // 1 egg L = 58 g
        assertThat(num(foods.get(2), "calories")).isEqualTo(999.0);   // already had macros: kept
        List<Map<String, Object>> alts = (List<Map<String, Object>>) foods.get(2).get("alternatives");
        assertThat(num(alts.get(0), "calories")).isEqualTo(105.0);    // Pechuga de pavo
        assertThat(num(alts.get(0), "proteinGrams")).isEqualTo(22.0);
        assertThat(num(alts.get(1), "calories")).isEqualTo(416.0);    // Sardinas en aceite x 2
        assertThat(num(alts.get(2), "calories")).isEqualTo(5.0);      // kept
        // Alternatives never add up to the meal totals.
        Map<String, Object> meal = ((List<Map<String, Object>>) ((List<Map<String, Object>>) saved.get("days")).get(0).get("meals")).get(0);
        assertThat(num(meal, "totalCalories")).isEqualTo(1342.0);

        post("/api/trainer/diets/" + dietId + "/macros?overwrite=true", null, trainer);
        foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(num(foods.get(2), "calories")).isEqualTo(104.0);
        assertThat(num(((List<Map<String, Object>>) foods.get(2).get("alternatives")).get(2), "calories")).isEqualTo(216.0);
    }

    @Test
    void recalculating_keepsTheProductsPickedFromTheCatalog() {
        String trainer = trainerToken();
        // Picked in the editor: brand + supermarket and that product's own label values.
        Map<String, Object> oats = new HashMap<>(Map.of("foodName", "Copos de avena", "brand", "Hacendado", "supermarket", "Mercadona",
                "quantity", 70, "unit", "g", "calories", 123, "orderIndex", 0));
        oats.put("alternatives", List.of(Map.of("alternativeName", "Pechuga de pavo", "brand", "Campofrío",
                "quantity", 100, "unit", "g", "calories", 50)));
        Map<String, Object> diet = Map.of("name", "Dieta elegidos", "days", List.of(Map.of("name", "Día 1", "meals",
                List.of(Map.of("name", "Comida", "foods", List.of(oats))))));
        Long dietId = id(post("/api/trainer/diets", diet, trainer));

        var res = post("/api/trainer/diets/" + dietId + "/macros?overwrite=true", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("calculated", 2).containsEntry("total", 2);
        Map<String, Object> food = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(0);
        assertThat(num(food, "calories")).isEqualTo(123.0);
        assertThat(num(((List<Map<String, Object>>) food.get("alternatives")).get(0), "calories")).isEqualTo(50.0);
    }

    @Test
    void alternativesKeepTheirMacros_andFoodsTheirBrandAndSupermarket() {
        String trainer = trainerToken();
        Map<String, Object> rice = new HashMap<>(Map.of("foodName", "Arroz largo", "brand", "Hacendado", "supermarket", "Mercadona",
                "quantity", 80, "unit", "g", "calories", 280, "proteinGrams", 5.6, "carbsGrams", 61.6, "fatGrams", 0.7));
        rice.put("alternatives", List.of(Map.of("alternativeName", "Patata", "brand", "Hacendado", "supermarket", "Mercadona",
                "quantity", 300, "unit", "g", "calories", 231, "proteinGrams", 6, "carbsGrams", 51, "fatGrams", 0.3,
                "notes", "cocida")));
        Map<String, Object> diet = Map.of("name", "Dieta marcas", "days", List.of(Map.of("name", "Día 1", "meals",
                List.of(Map.of("name", "Comida", "foods", List.of(rice))))));
        var created = post("/api/trainer/diets", diet, trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long dietId = id(created);

        Map<String, Object> food = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(0);
        assertThat(food).containsEntry("brand", "Hacendado").containsEntry("supermarket", "Mercadona");
        Map<String, Object> alt = ((List<Map<String, Object>>) food.get("alternatives")).get(0);
        assertThat(alt).containsEntry("alternativeName", "Patata").containsEntry("brand", "Hacendado")
                .containsEntry("supermarket", "Mercadona").containsEntry("notes", "cocida");
        assertThat(num(alt, "calories")).isEqualTo(231.0);
        assertThat(num(alt, "proteinGrams")).isEqualTo(6.0);
        assertThat(num(alt, "carbsGrams")).isEqualTo(51.0);
        assertThat(num(alt, "fatGrams")).isEqualTo(0.3);

        // Update: the name written by hand (no brand), other macros for the alternative.
        Map<String, Object> handRice = new HashMap<>(Map.of("foodName", "Arroz de la abuela", "brand", " ", "quantity", 80,
                "unit", "g", "calories", 280));
        handRice.put("alternatives", List.of(Map.of("alternativeName", "Quinoa", "quantity", 70, "unit", "g", "calories", 258,
                "proteinGrams", 9.8, "carbsGrams", 45, "fatGrams", 4.2, "supermarket", "Lidl")));
        var updated = put("/api/trainer/diets/" + dietId, Map.of("name", "Dieta marcas", "days", List.of(Map.of("name", "Día 1",
                "meals", List.of(Map.of("name", "Comida", "foods", List.of(handRice)))))), trainer);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        food = foodsOf(updated.getBody()).get(0);
        assertThat(food.get("brand")).isNull();
        alt = ((List<Map<String, Object>>) food.get("alternatives")).get(0);
        assertThat(alt).containsEntry("alternativeName", "Quinoa").containsEntry("supermarket", "Lidl");
        assertThat(alt.get("brand")).isNull();
        assertThat(num(alt, "fatGrams")).isEqualTo(4.2);
        assertThat(num(food, "calories")).isEqualTo(280.0);
        assertThat(num(foodsOf(updated.getBody()).get(0), "calories")).isEqualTo(num(mealOf(updated.getBody()), "totalCalories"));

        // Duplicate copies everything.
        var copy = post("/api/trainer/diets/" + dietId + "/duplicate", null, trainer);
        Map<String, Object> copiedAlt = ((List<Map<String, Object>>) foodsOf(copy.getBody()).get(0).get("alternatives")).get(0);
        assertThat(copiedAlt).containsEntry("alternativeName", "Quinoa").containsEntry("supermarket", "Lidl");
        assertThat(num(copiedAlt, "calories")).isEqualTo(258.0);
        assertThat(num(copiedAlt, "proteinGrams")).isEqualTo(9.8);
    }

    @Test
    void dietPdf_showsAlternativesAndTheAttributionButNoBrands() throws IOException {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "pdf", "pdf@mail.com", "pdf12345");
        Map<String, Object> rice = new HashMap<>(Map.of("foodName", "Arroz largo", "brand", "Hacendado", "supermarket", "Mercadona",
                "quantity", 80, "unit", "g", "calories", 280));
        rice.put("alternatives", List.of(Map.of("alternativeName", "Patata", "quantity", 300, "unit", "g", "calories", 231,
                "proteinGrams", 6, "carbsGrams", 51, "fatGrams", 0.3)));
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Dieta PDF", "days", List.of(Map.of("name", "Día 1", "meals",
                List.of(Map.of("name", "Comida", "foods", List.of(rice)))))), trainer));
        post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer);

        ResponseEntity<byte[]> pdf = rest.exchange("/api/clients/" + clientId + "/diets/active/pdf", HttpMethod.GET,
                new HttpEntity<>(bearer(trainer)), byte[].class);
        assertThat(pdf.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(new String(pdf.getBody(), 0, 4, StandardCharsets.ISO_8859_1)).isEqualTo("%PDF");
        // Table cells wrap: compare with the line breaks as spaces (the cells of a row come out joined).
        String text = new PdfTextExtractor(new PdfReader(pdf.getBody())).getTextFromPage(1).replaceAll("[\\s\\u2002]+", " ");
        // The client sees neither the brand nor the supermarket.
        assertThat(text).contains("Arroz largo").doesNotContain("Hacendado").doesNotContain("Mercadona")
                .contains("o bien Patata300 g2316510,3")
                .contains("Valores orientativos. Contiene información de Open Food Facts (ODbL).");
    }

    // ── Public dataset (ODbL) ────────────────────────────────────────────

    @Test
    void dataset_isPublic_zipWithCsvAndLicence_withTheWholeCatalogAndNoBarcodes() throws IOException {
        ResponseEntity<byte[]> res = rest.exchange("/api/public/foods/dataset", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), byte[].class);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getHeaders().getContentType()).hasToString("application/zip");
        assertThat(res.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION))
                .contains("attachment").contains("alimentos-open-food-facts-es.zip");
        assertThat(res.getHeaders().getFirst("X-License")).isEqualTo("ODbL-1.0");

        Map<String, String> files = unzip(res.getBody());
        assertThat(files).containsOnlyKeys("LEEME.txt", "alimentos_espana.csv");
        // ODbL 4.2: the licence travels with the database.
        assertThat(files.get("LEEME.txt")).contains("Contiene información de Open Food Facts")
                .contains("https://opendatacommons.org/licenses/odbl/1-0/")
                .contains("https://opendatacommons.org/licenses/dbcl/1-0/")
                .contains("2026-10-07").contains("Productos: " + SAMPLE_PRODUCTS);
        String csv = files.get("alimentos_espana.csv");
        assertThat(csv).startsWith("﻿nombre;marca;supermercado;cantidad;kcal_100g;proteinas_100g;carbohidratos_100g;grasas_100g;revisar\r\n");
        assertThat(csv).doesNotContain("codigo_barras").doesNotContain("8410087044101");
        assertThat(csv).contains("\"\"\"Miguelitos\"\" rellenos de crema\";Dulcesol;;;429;3,5;51;23;\r\n");
        assertThat(csv).contains("Jamón serrano;Navidul;Mercadona, El Corte Inglés;100 g;241;31;0,5;13;\r\n");
        assertThat(csv).contains("Galletas María;Fontaneda;Dia;800 g;440;7;72;14;si\r\n");
        // Same format as the shipped file: it can be imported again as it is.
        List<FoodCsv.Product> back = FoodCsvImporter.readAll(() -> new StringReader(csv));
        assertThat(back).hasSize(SAMPLE_PRODUCTS);

        // Second download: same bytes (built once).
        assertThat(rest.exchange("/api/public/foods/dataset", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), byte[].class).getBody())
                .isEqualTo(res.getBody());
    }

    @Test
    void datasetInfo_isPublic() {
        var res = get("/api/public/foods/dataset/info", null);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("source", "Open Food Facts")
                .containsEntry("sourceUrl", "https://es.openfoodfacts.org")
                .containsEntry("license", "ODbL 1.0")
                .containsEntry("licenseUrl", "https://opendatacommons.org/licenses/odbl/1-0/")
                .containsEntry("dataDate", "2026-10-07");
        assertThat(((Number) res.getBody().get("products")).intValue()).isEqualTo(SAMPLE_PRODUCTS);
    }

    @Test
    void datasetInfo_givesTheRealSizeOfTheZip_andTheChainsWithMostProducts() {
        Map<String, Object> info = get("/api/public/foods/dataset/info", null).getBody();
        byte[] zip = rest.exchange("/api/public/foods/dataset", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), byte[].class).getBody();
        assertThat(((Number) info.get("sizeBytes")).longValue()).isEqualTo(zip.length);

        // Same counts as /api/foods/supermarkets (only for the trainer), most first, ties alphabetically:
        // Mercadona 7, Carrefour 3, then Alcampo, Dia, Eroski and Lidl with 2 (Lidl is the 6th).
        List<Map<String, Object>> top = (List<Map<String, Object>>) info.get("topSupermarkets");
        assertThat(top).extracting(m -> m.get("name")).containsExactly("Mercadona", "Carrefour", "Alcampo", "Dia", "Eroski");
        assertThat(top).extracting(m -> ((Number) m.get("products")).intValue()).containsExactly(7, 3, 2, 2, 2);
    }

    @Test
    void sample_isPublic_realRowsWrittenAsInTheFile_withOneLabelToReviewLast() throws IOException {
        ResponseEntity<Map<String, Object>> res = get("/api/public/foods/sample?limit=4", null);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat((List<String>) res.getBody().get("columns")).isEqualTo(FoodCsv.HEADER);
        List<List<String>> rows = (List<List<String>>) res.getBody().get("rows");
        // One product per everyday food, with brand, chain and size (no yogurt or egg whites in the test file;
        // "Pechuga de pollo" before "... finas lonchas": the narrowest), then the label to check.
        assertThat(rows).containsExactly(
                List.of("Copos de avena", "Hacendado", "Mercadona", "500 g", "372", "13,5", "58,7", "7", ""),
                List.of("Pechuga de pollo", "Hacendado", "Mercadona", "500 g", "104", "21,5", "1", "1,5", ""),
                List.of("Arroz largo", "Hacendado", "Mercadona", "1 kg", "350", "7", "77", "0,9", ""),
                List.of("Galletas María", "Fontaneda", "Dia", "800 g", "440", "7", "72", "14", "si"));
        // They are rows of the file people download, written the same way.
        String csv = unzip(rest.exchange("/api/public/foods/dataset", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), byte[].class)
                .getBody()).get("alimentos_espana.csv");
        rows.forEach(row -> assertThat(csv).contains(FoodCsv.line(row)));

        // Default 4; at most 8 (here the 5 complete everyday products + the one to check); one row = no label to check.
        assertThat((List<?>) get("/api/public/foods/sample", null).getBody().get("rows")).hasSize(4);
        List<List<String>> all = (List<List<String>>) get("/api/public/foods/sample?limit=50", null).getBody().get("rows");
        assertThat(all).extracting(r -> r.get(0))
                .containsExactly("Copos de avena", "Pechuga de pollo", "Arroz largo", "Leche entera", "Huevos frescos L", "Galletas María");
        assertThat((List<List<String>>) get("/api/public/foods/sample?limit=1", null).getBody().get("rows"))
                .extracting(r -> r.get(0)).containsExactly("Copos de avena");
    }

    // ── helpers ──────────────────────────────────────────────────────────

    private static Map<String, String> unzip(byte[] zip) throws IOException {
        Map<String, String> files = new LinkedHashMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip), StandardCharsets.UTF_8)) {
            for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                files.put(e.getName(), new String(in.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        return files;
    }

    private List<Map<String, Object>> search(String query, String token) {
        ResponseEntity<List<Map<String, Object>>> res = getList("/api/foods/search?q=" + query, token);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        return res.getBody();
    }

    private static List<String> names(List<Map<String, Object>> foods) {
        return foods.stream().map(f -> (String) f.get("name")).toList();
    }

    private static Map<String, Object> item(String name, Integer quantity, String unit) {
        Map<String, Object> m = new HashMap<>();
        m.put("foodName", name);
        m.put("quantity", quantity);
        m.put("unit", unit);
        return m;
    }

    private static Map<String, Object> mealOf(Map<String, Object> diet) {
        Map<String, Object> day = ((List<Map<String, Object>>) diet.get("days")).get(0);
        return ((List<Map<String, Object>>) day.get("meals")).get(0);
    }

    private static List<Map<String, Object>> foodsOf(Map<String, Object> diet) {
        return (List<Map<String, Object>>) mealOf(diet).get("foods");
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }
}
