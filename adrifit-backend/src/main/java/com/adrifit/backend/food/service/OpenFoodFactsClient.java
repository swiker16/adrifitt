package com.adrifit.backend.food.service;

import com.adrifit.backend.common.exception.ExternalServiceException;
import com.adrifit.backend.food.dto.FoodResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Objects;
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
 * Open Food Facts full-text search through Search-a-licious (https://search.openfoodfacts.org), the
 * search service the Open Food Facts API documentation recommends. No API key; every request must
 * send a User-Agent "AppName/Version (ContactEmail)". Search is rate limited, so it is never called
 * while typing (only on an explicit search or when filling a diet).
 */
@Component
public class OpenFoodFactsClient {

    private static final Logger log = LoggerFactory.getLogger(OpenFoodFactsClient.class);
    private static final ParameterizedTypeReference<Map<String, Object>> JSON = new ParameterizedTypeReference<>() {
    };
    private static final String FIELDS = "code,product_name,product_name_es,brands,nutriments";

    private final boolean enabled;
    private final String countryFilter;
    private final RestClient http;

    public OpenFoodFactsClient(@Value("${adrifit.foods.open-food-facts.enabled:true}") boolean enabled,
                               @Value("${adrifit.foods.open-food-facts.search-url:https://search.openfoodfacts.org}") String searchUrl,
                               @Value("${adrifit.foods.open-food-facts.contact-email:hola@adrifitt.app}") String contactEmail,
                               @Value("${adrifit.foods.open-food-facts.country:en:spain}") String country) {
        this.enabled = enabled;
        this.countryFilter = country == null || country.isBlank() ? "" : " countries_tags:\"" + country.trim() + "\"";
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NORMAL).build());
        factory.setReadTimeout(Duration.ofSeconds(15));
        this.http = RestClient.builder()
                .requestFactory(factory)
                .baseUrl(searchUrl)
                .defaultHeader("User-Agent", "AdriFitt/1.0 (" + (contactEmail == null || contactEmail.isBlank() ? "hola@adrifitt.app" : contactEmail.trim()) + ")")
                .build();
    }

    /**
     * Products for the text (Spanish names work), sold in the configured country, that have kcal,
     * protein, carbs and fat on their label, in relevance order.
     */
    @SuppressWarnings("unchecked")
    public List<FoodResponse> search(String text, int pageSize) {
        Map<String, Object> body = call(() -> http.get()
                .uri(u -> u.path("/search")
                        .queryParam("q", "{q}")
                        .queryParam("langs", "es,en")
                        .queryParam("page_size", Math.max(1, Math.min(pageSize, 50)))
                        .queryParam("fields", FIELDS)
                        .build(lucene(text) + countryFilter))
                .retrieve()
                .body(JSON));
        List<Map<String, Object>> hits = body == null ? List.of() : (List<Map<String, Object>>) body.getOrDefault("hits", List.of());
        return hits.stream().map(OpenFoodFactsClient::toFood).filter(Objects::nonNull).toList();
    }

    /** Free text never breaks the Lucene query: special characters become spaces. */
    static String lucene(String text) {
        return text.replaceAll("[+\\-&|!(){}\\[\\]^\"~*?:\\\\/%]", " ").replaceAll("\\s+", " ").trim();
    }

    private Map<String, Object> call(java.util.function.Supplier<Map<String, Object>> request) {
        if (!enabled) {
            throw new ExternalServiceException("La búsqueda en Open Food Facts está desactivada.");
        }
        try {
            try {
                return request.get();
            } catch (RestClientResponseException e) {
                // Busy (rate limit / overload): one retry after a short pause.
                if (!e.getStatusCode().is5xxServerError() && !e.getStatusCode().isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS)) {
                    throw e;
                }
                pause();
                return request.get();
            }
        } catch (RestClientResponseException e) {
            log.warn("Open Food Facts answered {}", e.getStatusCode());
            if (e.getStatusCode().isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS) || e.getStatusCode().isSameCodeAs(HttpStatus.SERVICE_UNAVAILABLE)) {
                throw new ExternalServiceException("Open Food Facts está recibiendo demasiadas consultas. Inténtalo dentro de un minuto.");
            }
            throw new ExternalServiceException("Open Food Facts no responde ahora mismo. Inténtalo en unos minutos.");
        } catch (RestClientException e) {
            log.warn("Open Food Facts unreachable: {}", e.getMessage());
            throw new ExternalServiceException("No se ha podido conectar con Open Food Facts. Inténtalo en unos minutos.");
        }
    }

    private static void pause() {
        try {
            Thread.sleep(2000);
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
        String brand = null;
        if (p.get("brands") instanceof List<?> list && !list.isEmpty()) {
            brand = text(list.get(0));
        } else if (p.get("brands") instanceof String s) {
            brand = text(s.split(",")[0]);
        }
        return new FoodResponse(text(p.get("code")), cut(name, 200), brand == null ? null : cut(brand, 120),
                round(kcal), round(protein), round(carbs), round(fat), fiber == null || over100(fiber) ? null : round(fiber));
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
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static BigDecimal number(Object o) {
        BigDecimal v = null;
        if (o instanceof Number num) {
            v = new BigDecimal(num.toString());
        } else if (o instanceof String s && !s.isBlank()) {
            try {
                v = new BigDecimal(s.trim().replace(',', '.'));
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return v == null || v.signum() < 0 ? null : v;
    }
}
