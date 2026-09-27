package com.adrifit.backend.food;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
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

    /** Local stand-in for Open Food Facts (Search-a-licious), so the tests never depend on the internet. */
    private static final HttpServer OFF;
    private static final AtomicReference<String> LAST_QUERY = new AtomicReference<>();
    private static final AtomicReference<String> LAST_AGENT = new AtomicReference<>();

    static {
        try {
            OFF = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        OFF.createContext("/search", ex -> {
            String query = URLDecoder.decode(ex.getRequestURI().getRawQuery(), StandardCharsets.UTF_8);
            LAST_QUERY.set(query);
            LAST_AGENT.set(ex.getRequestHeaders().getFirst("User-Agent"));
            String q = query.replaceAll(".*[?&]?q=([^&]*).*", "$1");
            String body;
            if (q.startsWith("limite")) {
                respond(ex, 429, "{}");
                return;
            } else if (q.startsWith("pechuga de pollo")) {
                body = hits(
                        hit("111", "Pechuga de pollo", "Hacendado", 104, 21.5, 1, 1.5),
                        hit("112", "Pechuga de pollo finas lonchas", "Hacendado", 84, 16.9, 1.3, 1.2),
                        hit("113", "Pechuga de pollo marinada", "X", 900, 90, 90, 90),   // wrong label: outlier
                        hit("114", "Nuggets de pechuga de pollo", "Y", 250, 14, 18, 13),
                        hit("115", "Pechuga de pollo sin tabla", "Z", -1, 0, 0, 0));
            } else if (q.startsWith("copos de avena")) {
                body = hits(hit("221", "Copos de avena", "Hacendado", 372, 13.5, 58.7, 7));
            } else if (q.startsWith("huevos frescos")) {
                body = hits(hit("331", "Huevos frescos L", "Eroski", 143, 12.6, 0.7, 9.5));
            } else if (q.startsWith("salmon fresco")) {
                body = hits(hit("441", "Mini panettone", "P", 472, 8, 52, 24), hit("442", "Salmón fresco", "S", 216, 18.7, 0, 15.7));
            } else {
                body = hits();
            }
            respond(ex, 200, body);
        });
        OFF.start();
    }

    @DynamicPropertySource
    static void openFoodFacts(DynamicPropertyRegistry registry) {
        registry.add("adrifit.foods.open-food-facts.enabled", () -> "true");
        registry.add("adrifit.foods.open-food-facts.search-url", () -> "http://127.0.0.1:" + OFF.getAddress().getPort());
        registry.add("adrifit.foods.open-food-facts.contact-email", () -> "test@adrifitt.app");
    }

    @AfterAll
    static void stopStub() {
        OFF.stop(0);
    }

    private static String hits(String... hits) {
        return "{\"hits\": [" + String.join(",", hits) + "], \"page\": 1}";
    }

    private static String hit(String code, String name, String brand, double kcal, double p, double c, double f) {
        String nutriments = kcal < 0 ? "{}" : ("{\"energy-kcal_100g\": %s, \"proteins_100g\": %s, \"carbohydrates_100g\": %s, \"fat_100g\": %s}")
                .formatted(kcal, p, c, f);
        return "{\"code\": \"%s\", \"product_name_es\": \"%s\", \"brands\": [\"%s\"], \"nutriments\": %s}".formatted(code, name, brand, nutriments);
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
    void search_goesToOpenFoodFacts_withUserAgentAndSpainFilter() {
        List<Map<String, Object>> found = getList("/api/foods/search?q=pechuga de pollo", trainerToken()).getBody();

        assertThat(LAST_AGENT.get()).isEqualTo("AdriFitt/1.0 (test@adrifitt.app)");
        assertThat(LAST_QUERY.get()).contains("countries_tags:\"en:spain\"", "langs=es,en");
        // The product without nutrition table is skipped.
        assertThat(found).hasSize(4);
        assertThat(found.get(0)).containsEntry("code", "111").containsEntry("name", "Pechuga de pollo").containsEntry("brand", "Hacendado");
        assertThat(num(found.get(0), "kcal")).isEqualTo(104.0);
    }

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
        assertThat(num(r.get(2), "carbs")).isEqualTo(41.1);       // 58.7 x 0.7
        assertThat(r.get(3)).containsEntry("status", "NOT_FOUND");
        assertThat(num(r.get(4), "calories")).isEqualTo(432.0);   // "Salmón fresco", not the panettone
        assertThat(r.get(5)).containsEntry("status", "UNIT");
        assertThat(res.getBody()).containsEntry("calculated", 4);
    }

    @Test
    void dietMacros_areFilledFromOpenFoodFacts() {
        String trainer = trainerToken();
        Map<String, Object> diet = Map.of("name", "Dieta OFF", "days", List.of(Map.of(
                "name", "Día ON", "dayNumber", 1, "orderIndex", 0,
                "meals", List.of(Map.of("name", "Comida 1", "orderIndex", 0, "foods", List.of(
                        Map.of("foodName", "Copos de avena", "quantity", 70, "unit", "g", "orderIndex", 0),
                        Map.of("foodName", "Huevo talla L", "quantity", 1, "unit", "ud", "orderIndex", 1),
                        Map.of("foodName", "Pechuga de pollo", "quantity", 100, "unit", "g", "calories", 999, "orderIndex", 2),
                        Map.of("foodName", "Algo raro", "quantity", 50, "unit", "g", "orderIndex", 3)))))));
        Long dietId = id(post("/api/trainer/diets", diet, trainer));

        var res = post("/api/trainer/diets/" + dietId + "/macros", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(res.getBody()).containsEntry("calculated", 3).containsEntry("total", 4);
        assertThat((List<String>) res.getBody().get("missing")).containsExactly("Algo raro (no está en Open Food Facts)");
        List<Map<String, Object>> foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(num(foods.get(0), "calories")).isEqualTo(260.0);   // 372 x 0.7
        assertThat(num(foods.get(1), "calories")).isEqualTo(83.0);    // 1 egg L = 58 g
        assertThat(num(foods.get(2), "calories")).isEqualTo(999.0);   // already had macros: kept

        post("/api/trainer/diets/" + dietId + "/macros?overwrite=true", null, trainer);
        assertThat(num(foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(2), "calories")).isEqualTo(104.0);
    }

    @Test
    void openFoodFactsBusy_isExplained() {
        var res = get("/api/foods/search?q=limite", trainerToken());
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat((String) res.getBody().get("message")).contains("demasiadas consultas");
    }

    @Test
    void onlyTheTrainerSearches() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        assertThat(get("/api/foods/search?q=arroz", login("ana", "ana12345")).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/foods/search?q=arroz", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void noFoodTableIsKept() {
        assertThat(count("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) = 'foods'")).isZero();
    }

    private static Map<String, Object> item(String name, Integer quantity, String unit) {
        Map<String, Object> m = new HashMap<>();
        m.put("foodName", name);
        m.put("quantity", quantity);
        m.put("unit", unit);
        return m;
    }

    private static List<Map<String, Object>> foodsOf(Map<String, Object> diet) {
        Map<String, Object> day = ((List<Map<String, Object>>) diet.get("days")).get(0);
        Map<String, Object> meal = ((List<Map<String, Object>>) day.get("meals")).get(0);
        return (List<Map<String, Object>>) meal.get("foods");
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }
}
