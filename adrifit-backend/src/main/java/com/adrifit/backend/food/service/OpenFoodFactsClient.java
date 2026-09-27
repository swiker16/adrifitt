package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.ExternalServiceException;
import com.adrifit.backend.food.domain.FoodSource;
import com.adrifit.backend.food.dto.FoodResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.time.Duration;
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
 * Open Food Facts (https://world.openfoodfacts.org): free, open database of packaged food with
 * the nutrition label of each product. No API key; the only requirement is a descriptive
 * User-Agent. Used to find the macros of a specific product by name or barcode.
 */
@Component
public class OpenFoodFactsClient {

    private static final Logger log = LoggerFactory.getLogger(OpenFoodFactsClient.class);
    private static final String FIELDS = "code,product_name,product_name_es,brands,nutriments";
    private static final ParameterizedTypeReference<Map<String, Object>> JSON = new ParameterizedTypeReference<>() {
    };

    private final boolean enabled;
    private final RestClient http;

    public OpenFoodFactsClient(@Value("${adrifit.foods.open-food-facts.enabled:true}") boolean enabled,
                               @Value("${adrifit.foods.open-food-facts.base-url:https://world.openfoodfacts.org}") String baseUrl) {
        this.enabled = enabled;
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NORMAL).build());
        factory.setReadTimeout(Duration.ofSeconds(12));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .baseUrl(baseUrl)
                .defaultHeader("User-Agent", "AdriFitt/1.0 (personal training app)")
                .build();
    }

    public boolean isEnabled() {
        return enabled;
    }

    /** Products whose label has kcal, protein, carbs and fat (the rest are skipped). */
    @SuppressWarnings("unchecked")
    public List<FoodResponse> search(String query, int limit) {
        Map<String, Object> body = call(() -> http.get()
                .uri(u -> u.path("/cgi/search.pl")
                        .queryParam("search_terms", query)
                        .queryParam("search_simple", 1)
                        .queryParam("action", "process")
                        .queryParam("json", 1)
                        .queryParam("page_size", Math.min(50, limit * 2))
                        .queryParam("fields", FIELDS)
                        .build())
                .retrieve()
                .body(JSON));
        List<Map<String, Object>> products = body == null ? List.of()
                : (List<Map<String, Object>>) body.getOrDefault("products", List.of());
        return products.stream().map(OpenFoodFactsClient::toFood).filter(Objects::nonNull).limit(limit).toList();
    }

    @SuppressWarnings("unchecked")
    public Optional<FoodResponse> findByBarcode(String barcode) {
        Map<String, Object> body;
        try {
            body = call(() -> http.get()
                    .uri(u -> u.path("/api/v2/product/{code}").queryParam("fields", FIELDS).build(barcode))
                    .retrieve()
                    .body(JSON));
        } catch (NotFound e) {
            return Optional.empty();
        }
        if (body == null || !(body.get("product") instanceof Map<?, ?> product)) {
            return Optional.empty();
        }
        Map<String, Object> p = new java.util.HashMap<>((Map<String, Object>) product);
        p.putIfAbsent("code", barcode);
        return Optional.ofNullable(toFood(p));
    }

    private Map<String, Object> call(java.util.function.Supplier<Map<String, Object>> request) {
        if (!enabled) {
            throw new ExternalServiceException("La búsqueda en Open Food Facts está desactivada.");
        }
        try {
            try {
                return request.get();
            } catch (RestClientResponseException e) {
                // Their search is sometimes briefly overloaded (502/503/504): one retry after a pause.
                if (!e.getStatusCode().is5xxServerError()) {
                    throw e;
                }
                sleep();
                return request.get();
            }
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().isSameCodeAs(HttpStatus.NOT_FOUND)) {
                throw new NotFound();
            }
            log.warn("Open Food Facts answered {}", e.getStatusCode());
            throw new ExternalServiceException("Open Food Facts no responde ahora mismo. Inténtalo en unos minutos.");
        } catch (RestClientException e) {
            log.warn("Open Food Facts unreachable: {}", e.getMessage());
            throw new ExternalServiceException("No se ha podido conectar con Open Food Facts. Inténtalo en unos minutos.");
        }
    }

    private static void sleep() {
        try {
            Thread.sleep(1200);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }

    @SuppressWarnings("unchecked")
    static FoodResponse toFood(Map<String, Object> p) {
        String name = text(p.get("product_name_es"));
        if (name == null) {
            name = text(p.get("product_name"));
        }
        if (name == null || !(p.get("nutriments") instanceof Map<?, ?> raw)) {
            return null;
        }
        Map<String, Object> n = (Map<String, Object>) raw;
        BigDecimal kcal = number(n.get("energy-kcal_100g"));
        if (kcal == null && number(n.get("energy_100g")) != null) {
            kcal = number(n.get("energy_100g")).divide(BigDecimal.valueOf(4.184), 2, RoundingMode.HALF_UP);
        }
        BigDecimal protein = number(n.get("proteins_100g"));
        BigDecimal carbs = number(n.get("carbohydrates_100g"));
        BigDecimal fat = number(n.get("fat_100g"));
        if (kcal == null || protein == null || carbs == null || fat == null
                || kcal.compareTo(BigDecimal.valueOf(900)) > 0 || over100(protein) || over100(carbs) || over100(fat)) {
            return null;
        }
        BigDecimal fiber = number(n.get("fiber_100g"));
        String brands = text(p.get("brands"));
        String brand = brands == null ? null : brands.split(",")[0].trim();
        String code = text(p.get("code"));
        return new FoodResponse(null, cut(name, 200), cut(brand, 120), null, round(kcal), round(protein), round(carbs), round(fat),
                fiber == null || over100(fiber) ? null : round(fiber), null,
                code != null && code.matches("\\d{6,32}") ? code : null, FoodSource.OPEN_FOOD_FACTS,
                code != null && code.matches("\\d{6,32}") ? code : null);
    }

    private static boolean over100(BigDecimal v) {
        return v.compareTo(BigDecimal.valueOf(100)) > 0;
    }

    private static BigDecimal round(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    private static String text(Object o) {
        if (o == null) {
            return null;
        }
        String s = o.toString().trim();
        return s.isEmpty() ? null : s;
    }

    private static String cut(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }

    private static BigDecimal number(Object o) {
        if (o instanceof Number num) {
            BigDecimal v = new BigDecimal(num.toString());
            return v.signum() < 0 ? null : v;
        }
        if (o instanceof String s && !s.isBlank()) {
            try {
                BigDecimal v = new BigDecimal(s.trim().replace(',', '.'));
                return v.signum() < 0 ? null : v;
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    private static final class NotFound extends RuntimeException {
        NotFound() {
            super(null, null, false, false);
        }
    }
}
