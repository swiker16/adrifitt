package com.adrifit.backend.food;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

class FoodIT extends AbstractIntegrationTest {

    /** Local stand-in for Open Food Facts and USDA FoodData Central: tests never depend on the internet. */
    private static final HttpServer OFF;
    private static final AtomicInteger OFF_CALLS = new AtomicInteger();
    private static final java.util.concurrent.atomic.AtomicBoolean OFF_BUSY = new java.util.concurrent.atomic.AtomicBoolean(true);

    static {
        try {
            OFF = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        OFF.createContext("/cgi/search.pl", ex -> {
            OFF_CALLS.incrementAndGet();
            // "sobrecarga": first call answers 503 like the real service sometimes does.
            if (ex.getRequestURI().getQuery().contains("sobrecarga") && OFF_BUSY.getAndSet(false)) {
                respond(ex, 503, "{}");
                return;
            }
            respond(ex, 200, """
                    {"count": 3, "products": [
                      {"code": "8480000123456", "product_name_es": "Yogur proteico natural", "brands": "Hacendado, Mercadona",
                       "nutriments": {"energy-kcal_100g": 57, "proteins_100g": 10, "carbohydrates_100g": "3,9", "fat_100g": 0.1}},
                      {"code": "1111111111111", "product_name": "Sin tabla", "nutriments": {}},
                      {"code": "2222222222222", "product_name": "Solo kJ", "brands": "X",
                       "nutriments": {"energy_100g": 1046, "proteins_100g": 5, "carbohydrates_100g": 50, "fat_100g": 1}}
                    ]}""");
        });
        OFF.createContext("/api/v2/product/", ex -> {
            OFF_CALLS.incrementAndGet();
            if (ex.getRequestURI().getPath().endsWith("/8480000123456")) {
                respond(ex, 200, """
                        {"status": 1, "product": {"product_name_es": "Yogur proteico natural", "brands": "Hacendado",
                         "nutriments": {"energy-kcal_100g": 57, "proteins_100g": 10, "carbohydrates_100g": 3.9, "fat_100g": 0.1}}}""");
            } else {
                respond(ex, 404, "{\"status\": 0, \"status_verbose\": \"product not found\"}");
            }
        });
        // USDA: search results use nutrientNumber/value, the detail endpoint nutrient.number/amount.
        OFF.createContext("/v1/foods/search", ex -> {
            OFF_CALLS.incrementAndGet();
            if (!ex.getRequestURI().getQuery().contains("api_key=test-key")) {
                respond(ex, 403, "{\"error\": {\"code\": \"API_KEY_INVALID\"}}");
                return;
            }
            respond(ex, 200, """
                    {"totalHits": 2, "foods": [
                      {"fdcId": 2646170, "description": "Chicken, breast, boneless, skinless, raw", "dataType": "Foundation",
                       "foodCategory": "Poultry Products", "foodNutrients": [
                         {"nutrientNumber": "203", "unitName": "G", "value": 22.5},
                         {"nutrientNumber": "204", "unitName": "G", "value": 1.93},
                         {"nutrientNumber": "205", "unitName": "G", "value": 0.0},
                         {"nutrientNumber": "268", "unitName": "kJ", "value": 469},
                         {"nutrientNumber": "957", "unitName": "KCAL", "value": 106},
                         {"nutrientNumber": "958", "unitName": "KCAL", "value": 112}]},
                      {"fdcId": 999, "description": "No energy", "foodNutrients": [{"nutrientNumber": "203", "unitName": "G", "value": 1}]}
                    ]}""");
        });
        OFF.createContext("/v1/food/", ex -> {
            OFF_CALLS.incrementAndGet();
            if (ex.getRequestURI().getPath().endsWith("/173944")) {
                respond(ex, 200, """
                        {"fdcId": 173944, "description": "Oats", "foodCategory": {"description": "Cereal Grains and Pasta"},
                         "foodNutrients": [
                           {"nutrient": {"number": "208", "unitName": "kcal"}, "amount": 389},
                           {"nutrient": {"number": "203", "unitName": "g"}, "amount": 16.9},
                           {"nutrient": {"number": "204", "unitName": "g"}, "amount": 6.9},
                           {"nutrient": {"number": "205", "unitName": "g"}, "amount": 66.3},
                           {"nutrient": {"number": "291", "unitName": "g"}, "amount": 10.6}]}""");
            } else {
                respond(ex, 404, "{}");
            }
        });
        OFF.start();
    }

    @DynamicPropertySource
    static void openFoodFacts(DynamicPropertyRegistry registry) {
        registry.add("adrifit.foods.open-food-facts.enabled", () -> "true");
        registry.add("adrifit.foods.open-food-facts.base-url", () -> "http://127.0.0.1:" + OFF.getAddress().getPort());
        registry.add("adrifit.foods.usda.enabled", () -> "true");
        registry.add("adrifit.foods.usda.base-url", () -> "http://127.0.0.1:" + OFF.getAddress().getPort());
        registry.add("adrifit.foods.usda.api-key", () -> "test-key");
    }

    @AfterAll
    static void stopStub() {
        OFF.stop(0);
    }

    private static void respond(com.sun.net.httpserver.HttpExchange ex, int status, String json) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(status, body.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(body);
        }
    }

    @Test
    void referenceCatalog_isSearchableIgnoringAccents() {
        String trainer = trainerToken();
        List<Map<String, Object>> found = getList("/api/foods?q=platano", trainer).getBody();
        assertThat(found).extracting(f -> f.get("name")).contains("Plátano");

        List<Map<String, Object>> pechuga = getList("/api/foods?q=PECHUGA", trainer).getBody();
        assertThat(pechuga).extracting(f -> f.get("name")).startsWith("Pechuga de pavo", "Pechuga de pollo");
        assertThat(pechuga.get(0).get("source")).isEqualTo("REFERENCE");

        assertThat(getList("/api/foods", trainer).getBody()).hasSizeGreaterThan(100);
    }

    @Test
    void calculate_convertsGramsAndUnits_andExplainsWhatCannotBeCalculated() {
        List<Map<String, Object>> items = List.of(
                item("Pechuga de pollo", 150, "g"),
                item("huevo TALLA l", 2, "ud"),
                item("AOVE", 1, "cda"),
                item("Vegetales", null, null),
                item("Comida inventada", 100, "g"),
                item("Pan blanco", 2, "tazas"));
        ResponseEntity<Map<String, Object>> res = post("/api/foods/calculate", Map.of("items", items), trainerToken());
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> r = results(res);

        assertThat(r.get(0)).containsEntry("status", "OK").containsEntry("catalogName", "Pechuga de pollo");
        assertThat(num(r.get(0), "calories")).isEqualTo(165.0);   // 110 kcal x 1.5
        assertThat(num(r.get(0), "protein")).isEqualTo(34.5);
        assertThat(num(r.get(1), "grams")).isEqualTo(120.0);      // 2 x 60 g
        assertThat(num(r.get(1), "calories")).isEqualTo(172.0);
        assertThat(num(r.get(2), "fat")).isEqualTo(15.0);          // 15 g of oil
        assertThat(r.get(3)).containsEntry("status", "NO_QUANTITY");
        assertThat(r.get(4)).containsEntry("status", "NOT_FOUND");
        assertThat(r.get(5)).containsEntry("status", "UNIT");
        assertThat(res.getBody()).containsEntry("calculated", 3);
        assertThat(num(res.getBody(), "totalCalories")).isEqualTo(165.0 + 172.0 + 135.0);
    }

    @Test
    void trainerFoods_crud_andTheyWinOverReferenceNames() {
        String trainer = trainerToken();
        Map<String, Object> body = food("Tortilla de claras Adri", "Casera", 60, 11, 1, 1);
        ResponseEntity<Map<String, Object>> created = post("/api/foods", body, trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("source", "CUSTOM");
        Long id = id(created);

        assertThat(post("/api/foods", body, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(post("/api/foods", food("", null, 1000, 1, 1, 1), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        body.put("kcal", 65);
        assertThat(num(put("/api/foods/" + id, body, trainer).getBody(), "kcal")).isEqualTo(65.0);

        // Same name as a reference food but another brand: the trainer's one is used to calculate.
        post("/api/foods", food("Pan blanco", "Panadería Pepe", 250, 9, 50, 1), trainer);
        Map<String, Object> calc = results(post("/api/foods/calculate", Map.of("items", List.of(item("pan blanco", 100, "g"))), trainer)).get(0);
        assertThat(num(calc, "calories")).isEqualTo(250.0);

        assertThat(delete("/api/foods/" + id, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(get("/api/foods/" + id, trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void openFoodFacts_searchAndImportByBarcode() {
        String trainer = trainerToken();
        List<Map<String, Object>> external = getList("/api/foods/external?provider=OPEN_FOOD_FACTS&q=yogur proteico", trainer).getBody();
        // The product without nutrition table is skipped; kJ are converted to kcal.
        assertThat(external).hasSize(2);
        assertThat(external.get(0)).containsEntry("name", "Yogur proteico natural").containsEntry("brand", "Hacendado")
                .containsEntry("barcode", "8480000123456").containsEntry("id", null);
        assertThat(num(external.get(0), "carbs")).isEqualTo(3.9);
        assertThat(num(external.get(1), "kcal")).isEqualTo(250.0);

        // A momentary 503 is retried once.
        assertThat(getList("/api/foods/external?provider=OPEN_FOOD_FACTS&q=sobrecarga", trainer).getBody()).hasSize(2);

        ResponseEntity<Map<String, Object>> imported = post("/api/foods/import", Map.of("provider", "OPEN_FOOD_FACTS", "externalId", "8480000123456"), trainer);
        assertThat(imported.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(imported.getBody()).containsEntry("source", "OPEN_FOOD_FACTS");
        Long id = id(imported);

        int calls = OFF_CALLS.get();
        assertThat(id(post("/api/foods/import", Map.of("provider", "OPEN_FOOD_FACTS", "externalId", "8480000123456"), trainer))).isEqualTo(id);
        assertThat(OFF_CALLS.get()).isEqualTo(calls);  // already in the catalog: no second call
        assertThat(getList("/api/foods/external?provider=OPEN_FOOD_FACTS&q=yogur proteico", trainer).getBody().get(0)).containsEntry("id", id.intValue());

        assertThat(post("/api/foods/import", Map.of("provider", "OPEN_FOOD_FACTS", "externalId", "9999999999"), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/foods/import", Map.of("provider", "OPEN_FOOD_FACTS", "externalId", "abc"), trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void usda_searchAndImport_availableCarbsAndSpanishRename() {
        String trainer = trainerToken();
        List<Map<String, Object>> found = getList("/api/foods/external?provider=USDA&q=chicken breast", trainer).getBody();
        // The food without energy is skipped; kcal from Atwater specific factors (not the kJ value).
        assertThat(found).hasSize(1);
        assertThat(found.get(0)).containsEntry("source", "USDA").containsEntry("externalId", "2646170")
                .containsEntry("category", "Poultry Products").containsEntry("id", null);
        assertThat(num(found.get(0), "kcal")).isEqualTo(112.0);
        assertThat(num(found.get(0), "protein")).isEqualTo(22.5);

        // Detail format; carbs stored as available carbs (66.3 - 10.6 fibre).
        ResponseEntity<Map<String, Object>> oats = post("/api/foods/import", Map.of("provider", "USDA", "externalId", "173944"), trainer);
        assertThat(oats.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(oats.getBody()).containsEntry("name", "Oats").containsEntry("source", "USDA").containsEntry("category", "Cereal Grains and Pasta");
        assertThat(num(oats.getBody(), "kcal")).isEqualTo(389.0);
        assertThat(num(oats.getBody(), "carbs")).isEqualTo(55.7);
        assertThat(num(oats.getBody(), "fiber")).isEqualTo(10.6);
        Long id = id(oats);
        assertThat(id(post("/api/foods/import", Map.of("provider", "USDA", "externalId", "173944"), trainer))).isEqualTo(id);

        // Renamed in Spanish it keeps its source and is used by the diets.
        Map<String, Object> body = food("Avena (USDA)", null, 389, 16.9, 55.7, 6.9);
        Map<String, Object> renamed = put("/api/foods/" + id, body, trainer).getBody();
        assertThat(renamed).containsEntry("source", "USDA").containsEntry("externalId", "173944");
        Map<String, Object> calc = results(post("/api/foods/calculate", Map.of("items", List.of(item("avena (usda)", 50, "g"))), trainer)).get(0);
        assertThat(num(calc, "calories")).isEqualTo(195.0);

        assertThat(post("/api/foods/import", Map.of("provider", "USDA", "externalId", "1"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void dietMacros_areFilledFromTheCatalog() {
        String trainer = trainerToken();
        Map<String, Object> diet = Map.of("name", "Dieta macros", "days", List.of(Map.of(
                "name", "Día ON", "dayNumber", 1, "orderIndex", 0,
                "meals", List.of(Map.of("name", "Comida 1", "orderIndex", 0, "foods", List.of(
                        Map.of("foodName", "Copos de avena", "quantity", 70, "unit", "g", "orderIndex", 0),
                        Map.of("foodName", "Plátano", "quantity", 1, "unit", "ud", "orderIndex", 1),
                        Map.of("foodName", "Vegetales", "orderIndex", 2, "notes", "A voluntad"),
                        Map.of("foodName", "Algo raro", "quantity", 50, "unit", "g", "orderIndex", 3),
                        Map.of("foodName", "Proteína whey", "quantity", 30, "unit", "g", "calories", 999, "orderIndex", 4)))))));
        Long dietId = id(post("/api/trainer/diets", diet, trainer));

        ResponseEntity<Map<String, Object>> res = post("/api/trainer/diets/" + dietId + "/calculate-macros", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("calculated", 3).containsEntry("total", 5);
        assertThat((List<String>) res.getBody().get("missing"))
                .containsExactly("Vegetales (sin cantidad)", "Algo raro (no está en la base de alimentos)");
        List<Map<String, Object>> foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(num(foods.get(0), "calories")).isEqualTo(260.0);  // 372 x 0.7
        assertThat(num(foods.get(1), "carbsGrams")).isEqualTo(24.0); // 120 g of banana
        assertThat(num(foods.get(4), "calories")).isEqualTo(999.0);  // kept: it already had macros

        post("/api/trainer/diets/" + dietId + "/calculate-macros?overwrite=true", null, trainer);
        foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(num(foods.get(4), "calories")).isEqualTo(117.0);  // 390 x 0.3
    }

    @Test
    void onlyTheTrainerUsesTheFoodApi() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(get("/api/foods/1", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(post("/api/foods/calculate", Map.of("items", List.of()), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/foods/1", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private static Map<String, Object> item(String name, Integer quantity, String unit) {
        Map<String, Object> m = new HashMap<>();
        m.put("foodName", name);
        m.put("quantity", quantity);
        m.put("unit", unit);
        return m;
    }

    private static Map<String, Object> food(String name, String brand, double kcal, double p, double c, double f) {
        Map<String, Object> m = new HashMap<>();
        m.put("name", name);
        m.put("brand", brand);
        m.put("kcal", kcal);
        m.put("protein", p);
        m.put("carbs", c);
        m.put("fat", f);
        return m;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> results(ResponseEntity<Map<String, Object>> res) {
        return (List<Map<String, Object>>) res.getBody().get("items");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> foodsOf(Map<String, Object> diet) {
        Map<String, Object> day = ((List<Map<String, Object>>) diet.get("days")).get(0);
        Map<String, Object> meal = ((List<Map<String, Object>>) day.get("meals")).get(0);
        return (List<Map<String, Object>>) meal.get("foods");
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }
}
