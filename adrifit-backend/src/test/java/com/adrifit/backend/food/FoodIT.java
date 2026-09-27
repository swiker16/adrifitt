package com.adrifit.backend.food;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SuppressWarnings("unchecked")
class FoodIT extends AbstractIntegrationTest {

    /** Local stand-in for USDA FoodData Central, so the tests never depend on the internet. */
    private static final HttpServer USDA;
    private static final AtomicReference<String> LAST_QUERY = new AtomicReference<>();

    static {
        try {
            USDA = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        USDA.createContext("/v1/foods/search", ex -> {
            String query = ex.getRequestURI().getQuery();
            LAST_QUERY.set(query);
            if (!query.contains("api_key=test-key")) {
                respond(ex, 403, "{\"error\": {\"code\": \"API_KEY_INVALID\"}}");
                return;
            }
            if (query.contains("limite")) {
                respond(ex, 429, "{}");
                return;
            }
            String q = java.net.URLDecoder.decode(ex.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
            if (q.contains("query=cereals oats")) {
                respond(ex, 200, food(173904, "Cereals, oats, regular and quick, not fortified, dry", 379, 13.2, 67.7, 6.52, 10.1));
                return;
            }
            if (q.contains("query=egg whole")) {
                respond(ex, 200, food(171287, "Egg, whole, raw, fresh", 143, 12.6, 0.72, 9.51, 0));
                return;
            }
            if (q.contains("query=bananas raw")) {
                respond(ex, 200, food(173944, "Bananas, raw", 89, 1.09, 22.8, 0.33, 2.6));
                return;
            }
            if (!q.contains("query=chicken")) {
                respond(ex, 200, "{\"totalHits\": 0, \"foods\": []}");
                return;
            }
            respond(ex, 200, """
                    {"totalHits": 3, "foods": [
                      {"fdcId": 2646170, "description": "Chicken, breast, boneless, skinless, raw", "dataType": "Foundation",
                       "foodCategory": "Poultry Products", "foodNutrients": [
                         {"nutrientNumber": "203", "unitName": "G", "value": 22.5},
                         {"nutrientNumber": "204", "unitName": "G", "value": 1.93},
                         {"nutrientNumber": "205", "unitName": "G", "value": 0.0},
                         {"nutrientNumber": "268", "unitName": "kJ", "value": 469},
                         {"nutrientNumber": "957", "unitName": "KCAL", "value": 106},
                         {"nutrientNumber": "958", "unitName": "KCAL", "value": 112}]},
                      {"fdcId": 173904, "description": "Cereals, oats, regular and quick, not fortified, dry", "dataType": "SR Legacy",
                       "foodCategory": "Breakfast Cereals", "foodNutrients": [
                         {"nutrientNumber": "208", "unitName": "KCAL", "value": 379},
                         {"nutrientNumber": "203", "unitName": "G", "value": 13.2},
                         {"nutrientNumber": "204", "unitName": "G", "value": 6.52},
                         {"nutrientNumber": "205", "unitName": "G", "value": 67.7},
                         {"nutrientNumber": "291", "unitName": "G", "value": 10.1}]},
                      {"fdcId": 999, "description": "No energy", "foodNutrients": [{"nutrientNumber": "203", "unitName": "G", "value": 1}]}
                    ]}""");
        });
        USDA.start();
    }

    private static String food(int id, String name, double kcal, double p, double c, double f, double fiber) {
        return ("{\"foods\": [{\"fdcId\": %d, \"description\": \"%s\", \"foodNutrients\": ["
                + "{\"nutrientNumber\": \"208\", \"unitName\": \"KCAL\", \"value\": %s},"
                + "{\"nutrientNumber\": \"203\", \"unitName\": \"G\", \"value\": %s},"
                + "{\"nutrientNumber\": \"205\", \"unitName\": \"G\", \"value\": %s},"
                + "{\"nutrientNumber\": \"204\", \"unitName\": \"G\", \"value\": %s},"
                + "{\"nutrientNumber\": \"291\", \"unitName\": \"G\", \"value\": %s}]}]}")
                .formatted(id, name, kcal, p, c, f, fiber);
    }

    @DynamicPropertySource
    static void usda(DynamicPropertyRegistry registry) {
        registry.add("adrifit.foods.usda.enabled", () -> "true");
        registry.add("adrifit.foods.usda.base-url", () -> "http://127.0.0.1:" + USDA.getAddress().getPort());
        registry.add("adrifit.foods.usda.api-key", () -> "test-key");
    }

    @AfterAll
    static void stopStub() {
        USDA.stop(0);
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
    void search_forwardsToUsda_andReturnsMacrosPer100g() {
        List<Map<String, Object>> found = getList("/api/foods/search?q=chicken breast", trainerToken()).getBody();

        assertThat(LAST_QUERY.get()).contains("query=chicken", "dataType=Foundation", "api_key=test-key");
        // The food without energy is skipped.
        assertThat(found).hasSize(2);
        Map<String, Object> chicken = found.get(0);
        assertThat(chicken).containsEntry("fdcId", "2646170").containsEntry("category", "Poultry Products");
        assertThat(num(chicken, "kcal")).isEqualTo(112.0);    // Atwater specific kcal, not the kJ value
        assertThat(num(chicken, "protein")).isEqualTo(22.5);
        Map<String, Object> oats = found.get(1);
        assertThat(num(oats, "kcal")).isEqualTo(379.0);
        assertThat(num(oats, "carbs")).isEqualTo(57.6);       // 67.7 - 10.1 fibre (available carbs)
        assertThat(num(oats, "fiber")).isEqualTo(10.1);
    }

    @Test
    void usdaErrors_areExplained() {
        var res = get("/api/foods/search?q=limite", trainerToken());
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat((String) res.getBody().get("message")).contains("USDA_API_KEY");
    }

    @Test
    void onlyTheTrainerSearches() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        assertThat(get("/api/foods/search?q=rice", login("ana", "ana12345")).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/foods/search?q=rice", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void macros_translateSpanishNames_andConvertUnits() {
        List<Map<String, Object>> items = List.of(
                item("Pechuga de pollo", 150, "g"),
                item("Huevo talla L", 2, "ud"),        // 2 x 58 g
                item("Copos de avena", 70, "g"),
                item("Vegetales", null, null),
                item("M.A.P (EAA)", 5, "g"),
                item("Plátano", 1, "taza"));
        var res = post("/api/foods/macros", Map.of("items", items), trainerToken());
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> r = (List<Map<String, Object>>) res.getBody().get("items");
        assertThat(r.get(0)).containsEntry("status", "OK");
        assertThat(num(r.get(0), "calories")).isEqualTo(168.0);   // 112 x 1.5
        assertThat(num(r.get(0), "protein")).isEqualTo(33.8);
        assertThat(num(r.get(1), "calories")).isEqualTo(166.0);   // 143 x 1.16
        assertThat(num(r.get(2), "carbs")).isEqualTo(40.3);       // (67.7 - 10.1) x 0.7
        assertThat(r.get(3)).containsEntry("status", "NOT_FOUND"); // "vegetables mixed..." not in the stub
        assertThat(r.get(4)).containsEntry("status", "NOT_FOUND"); // no translation, no exact USDA match
        assertThat(r.get(5)).containsEntry("status", "UNIT");
        assertThat(res.getBody()).containsEntry("calculated", 3);
    }

    @Test
    void dietMacros_areFilledFromUsda() {
        String trainer = trainerToken();
        Map<String, Object> diet = Map.of("name", "Dieta USDA", "days", List.of(Map.of(
                "name", "Día ON", "dayNumber", 1, "orderIndex", 0,
                "meals", List.of(Map.of("name", "Comida 1", "orderIndex", 0, "foods", List.of(
                        Map.of("foodName", "Copos de avena", "quantity", 70, "unit", "g", "orderIndex", 0),
                        Map.of("foodName", "Plátano", "quantity", 1, "unit", "ud", "orderIndex", 1),
                        Map.of("foodName", "Pechuga de pollo", "quantity", 100, "unit", "g", "calories", 999, "orderIndex", 2),
                        Map.of("foodName", "Algo raro", "quantity", 50, "unit", "g", "orderIndex", 3)))))));
        Long dietId = id(post("/api/trainer/diets", diet, trainer));

        var res = post("/api/trainer/diets/" + dietId + "/usda-macros", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("calculated", 3).containsEntry("total", 4);
        assertThat((List<String>) res.getBody().get("missing")).containsExactly("Algo raro (no está en USDA)");
        List<Map<String, Object>> foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(num(foods.get(0), "calories")).isEqualTo(265.0);   // 379 x 0.7
        assertThat(num(foods.get(1), "calories")).isEqualTo(107.0);   // 1 banana = 120 g
        assertThat(num(foods.get(2), "calories")).isEqualTo(999.0);   // already had macros: kept

        post("/api/trainer/diets/" + dietId + "/usda-macros?overwrite=true", null, trainer);
        assertThat(num(foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(2), "calories")).isEqualTo(112.0);
    }

    @Test
    void noFoodTableIsKept() {
        assertThat(count("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) = 'foods'")).isZero();
    }

    private static Map<String, Object> item(String name, Integer quantity, String unit) {
        Map<String, Object> m = new java.util.HashMap<>();
        m.put("foodName", name);
        m.put("quantity", quantity);
        m.put("unit", unit);
        return m;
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
