package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.ExternalServiceException;
import com.adrifit.backend.food.domain.FoodSource;
import com.adrifit.backend.food.dto.FoodResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * USDA FoodData Central (https://fdc.nal.usda.gov/api-guide): public nutrient database of the US
 * Department of Agriculture. Values per 100 g. Needs a free api.data.gov key ({@code USDA_API_KEY});
 * without one the shared {@code DEMO_KEY} is used, which only allows a few requests per hour.
 *
 * <p>Carbohydrates in USDA are "by difference" (fibre included, US style). They are stored as
 * available carbs (carbs - fibre), like EU labels and the rest of the catalog.
 */
@Component
public class UsdaFoodDataClient {

    private static final Logger log = LoggerFactory.getLogger(UsdaFoodDataClient.class);
    private static final ParameterizedTypeReference<Map<String, Object>> JSON = new ParameterizedTypeReference<>() {
    };
    /** Generic foods (lab analysed + standard reference); branded products are US-only. */
    private static final String DATA_TYPES = "Foundation,SR Legacy";

    // Nutrient numbers (legacy SR numbers, present in every FDC format)
    private static final String ENERGY_KCAL = "208";
    private static final String ENERGY_ATWATER_SPECIFIC = "958";
    private static final String ENERGY_ATWATER_GENERAL = "957";
    private static final String PROTEIN = "203";
    private static final String FAT = "204";
    private static final String CARBS = "205";
    private static final String FIBER = "291";

    private final boolean enabled;
    private final String apiKey;
    private final RestClient http;

    public UsdaFoodDataClient(@Value("${adrifit.foods.usda.enabled:true}") boolean enabled,
                              @Value("${adrifit.foods.usda.base-url:https://api.nal.usda.gov/fdc}") String baseUrl,
                              @Value("${adrifit.foods.usda.api-key:DEMO_KEY}") String apiKey) {
        this.enabled = enabled;
        this.apiKey = apiKey == null || apiKey.isBlank() ? "DEMO_KEY" : apiKey.trim();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NORMAL).build());
        factory.setReadTimeout(Duration.ofSeconds(12));
        this.http = RestClient.builder().requestFactory(factory).baseUrl(baseUrl).build();
    }

    /** Foods matching the query (USDA names are in English: "chicken breast", "oats"...). */
    @SuppressWarnings("unchecked")
    public List<FoodResponse> search(String query, int limit) {
        Map<String, Object> body = call(() -> http.get()
                .uri(u -> u.path("/v1/foods/search")
                        .queryParam("api_key", apiKey)
                        .queryParam("query", query)
                        .queryParam("dataType", DATA_TYPES)
                        .queryParam("pageSize", Math.min(50, limit * 2))
                        .build())
                .retrieve()
                .body(JSON));
        List<Map<String, Object>> foods = body == null ? List.of()
                : (List<Map<String, Object>>) body.getOrDefault("foods", List.of());
        return foods.stream().map(UsdaFoodDataClient::toFood).filter(Objects::nonNull).limit(limit).toList();
    }

    /** One food by its FoodData Central id. */
    public Optional<FoodResponse> findById(String fdcId) {
        try {
            Map<String, Object> body = call(() -> http.get()
                    .uri(u -> u.path("/v1/food/{id}").queryParam("api_key", apiKey).build(fdcId))
                    .retrieve()
                    .body(JSON));
            return Optional.ofNullable(body).map(UsdaFoodDataClient::toFood);
        } catch (NotFound e) {
            return Optional.empty();
        }
    }

    private Map<String, Object> call(java.util.function.Supplier<Map<String, Object>> request) {
        if (!enabled) {
            throw new ExternalServiceException("La búsqueda en USDA FoodData Central está desactivada.");
        }
        try {
            return request.get();
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().isSameCodeAs(HttpStatus.NOT_FOUND)) {
                throw new NotFound();
            }
            if (e.getStatusCode().isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS)) {
                throw new ExternalServiceException("Se ha alcanzado el límite de consultas a USDA. Configura una clave propia "
                        + "(USDA_API_KEY, gratis en api.data.gov) o inténtalo dentro de un rato.");
            }
            if (e.getStatusCode().isSameCodeAs(HttpStatus.FORBIDDEN) || e.getStatusCode().isSameCodeAs(HttpStatus.UNAUTHORIZED)) {
                throw new ExternalServiceException("La clave de la API de USDA (USDA_API_KEY) no es válida.");
            }
            log.warn("USDA FoodData Central answered {}", e.getStatusCode());
            throw new ExternalServiceException("USDA FoodData Central no responde ahora mismo. Inténtalo en unos minutos.");
        } catch (RestClientException e) {
            log.warn("USDA FoodData Central unreachable: {}", e.getMessage());
            throw new ExternalServiceException("No se ha podido conectar con USDA FoodData Central. Inténtalo en unos minutos.");
        }
    }

    /**
     * Search results carry {@code foodNutrients[{nutrientNumber, value, unitName}]}; the detail endpoint
     * {@code foodNutrients[{nutrient{number, unitName}, amount}]}. Both are handled.
     */
    @SuppressWarnings("unchecked")
    static FoodResponse toFood(Map<String, Object> f) {
        Object id = f.get("fdcId");
        String name = f.get("description") instanceof String s && !s.isBlank() ? s.trim() : null;
        if (id == null || name == null || !(f.get("foodNutrients") instanceof List<?> list)) {
            return null;
        }
        Map<String, BigDecimal> values = new HashMap<>();
        for (Object o : list) {
            if (!(o instanceof Map<?, ?> raw)) {
                continue;
            }
            Map<String, Object> n = (Map<String, Object>) raw;
            Map<String, Object> nutrient = n.get("nutrient") instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
            String number = str(n.getOrDefault("nutrientNumber", n.getOrDefault("number", nutrient.get("number"))));
            String unit = str(n.getOrDefault("unitName", nutrient.get("unitName")));
            BigDecimal value = number(n.containsKey("value") ? n.get("value") : n.get("amount"));
            if (number == null || value == null) {
                continue;
            }
            // Energy also comes in kJ (268) with other numbers; only keep kcal.
            if (number.startsWith("95") || ENERGY_KCAL.equals(number)) {
                if (unit != null && !unit.equalsIgnoreCase("kcal")) {
                    continue;
                }
            }
            values.putIfAbsent(number, value);
        }
        BigDecimal kcal = first(values, ENERGY_KCAL, ENERGY_ATWATER_SPECIFIC, ENERGY_ATWATER_GENERAL);
        BigDecimal protein = values.get(PROTEIN);
        BigDecimal fat = values.get(FAT);
        BigDecimal carbs = values.get(CARBS);
        if (kcal == null || protein == null || fat == null || carbs == null || kcal.compareTo(BigDecimal.valueOf(900)) > 0) {
            return null;
        }
        BigDecimal fiber = values.get(FIBER);
        BigDecimal available = fiber == null ? carbs : carbs.subtract(fiber).max(BigDecimal.ZERO);
        if (over100(protein) || over100(fat) || over100(available)) {
            return null;
        }
        String brand = f.get("brandOwner") instanceof String b && !b.isBlank() ? cut(b.trim(), 120) : null;
        String category = f.get("foodCategory") instanceof String c ? cut(c, 60)
                : f.get("foodCategory") instanceof Map<?, ?> c && c.get("description") instanceof String d ? cut(d, 60) : null;
        return new FoodResponse(null, cut(name, 200), brand, category, round(kcal), round(protein), round(available), round(fat),
                fiber == null || over100(fiber) ? null : round(fiber), null, null, FoodSource.USDA, id.toString());
    }

    private static BigDecimal first(Map<String, BigDecimal> values, String... numbers) {
        for (String n : numbers) {
            if (values.get(n) != null) {
                return values.get(n);
            }
        }
        return null;
    }

    private static boolean over100(BigDecimal v) {
        return v.compareTo(BigDecimal.valueOf(100)) > 0;
    }

    private static BigDecimal round(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    private static String cut(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static String str(Object o) {
        return o == null ? null : o.toString().trim();
    }

    private static BigDecimal number(Object o) {
        if (o instanceof Number num) {
            BigDecimal v = new BigDecimal(num.toString());
            return v.signum() < 0 ? null : v;
        }
        return null;
    }

    private static final class NotFound extends RuntimeException {
        NotFound() {
            super(null, null, false, false);
        }
    }
}
