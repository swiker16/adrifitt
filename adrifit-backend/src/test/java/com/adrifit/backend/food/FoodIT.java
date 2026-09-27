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
    void noFoodTableIsKept() {
        assertThat(count("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) = 'foods'")).isZero();
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }
}
