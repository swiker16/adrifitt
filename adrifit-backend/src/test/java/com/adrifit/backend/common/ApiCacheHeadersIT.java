package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * API answers must not stay in the browser's HTTP cache, which the app can't empty when logging out
 * (it only empties the service worker's caches, front: core/pwa/api-cache.ts). Progress photos used
 * to be cacheable for an hour; questionnaire photos and videos: LeadIT, TechniqueVideoIT.
 */
class ApiCacheHeadersIT extends AbstractIntegrationTest {

    @Test
    void personalData_photos_plansAndTokenPages_areNoStore() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(submitReport(client, 70.0, null, 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long photoId = jdbc.queryForObject("SELECT MAX(id) FROM progress_photos", Long.class);

        assertNoStore(rest.exchange("/api/auth/me", HttpMethod.GET, auth(client), String.class));
        assertNoStore(rest.exchange("/api/photos/" + photoId + "/content", HttpMethod.GET, auth(client), byte[].class));
        assertNoStore(rest.exchange("/api/plans", HttpMethod.GET, auth(trainer), String.class));
        assertNoStore(rest.exchange("/api/plans?activeOnly=true", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), String.class));
        assertNoStore(rest.exchange("/api/public/password-reset/unknown-token", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), String.class));
        assertNoStore(rest.exchange("/api/public/questionnaire/unknown-token", HttpMethod.GET, new HttpEntity<>(new HttpHeaders()), String.class));
    }

    private static void assertNoStore(ResponseEntity<?> response) {
        assertThat(response.getHeaders().getCacheControl()).as("Cache-Control (HTTP %s)", response.getStatusCode().value())
                .contains("no-store");
    }
}
