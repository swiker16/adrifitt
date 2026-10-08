package com.adrifit.backend.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.IntFunction;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/**
 * Brute force on the login: 5 failures per username / 20 per IP (IPv6: per /64) in 15 minutes → 429,
 * also when the requests arrive all at once. The IP is the one the trusted proxy reports (the tests
 * connect from 127.0.0.1, a trusted proxy), never one the browser made up in X-Forwarded-For.
 */
class LoginLimitsIT extends AbstractIntegrationTest {

    private ResponseEntity<Map<String, Object>> loginFrom(String forwardedFor, String username, String password) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        if (forwardedFor != null) {
            headers.set("X-Forwarded-For", forwardedFor);
        }
        return rest.exchange("/api/auth/login", HttpMethod.POST,
                new HttpEntity<>(Map.of("username", username, "password", password), headers), MAP);
    }

    @Test
    void fiveWrongPasswords_blockThatUsername_evenWithTheRightOne() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        createClient(trainerToken(), "luis", "luis@mail.com", "luis12345");

        for (int i = 0; i < 5; i++) {
            assertThat(loginFrom(null, "ana", "nope-" + i).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        }
        ResponseEntity<Map<String, Object>> blocked = loginFrom(null, "ana", "ana12345");
        assertThat(blocked.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat((String) blocked.getBody().get("message")).startsWith("Demasiados intentos fallidos. Espera 15 minutos");
        assertThat(blocked.getBody()).doesNotContainKey("token");
        // From another place too: what is protected is the account.
        assertThat(loginFrom("203.0.113.50", "ana", "ana12345").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);

        // Other accounts are not affected.
        assertThat(loginFrom(null, "luis", "luis12345").getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void aSuccessfulLogin_resetsTheUsernameCount() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");

        for (int round = 0; round < 2; round++) {
            for (int i = 0; i < 4; i++) {
                assertThat(loginFrom(null, "ana", "nope").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
            }
            assertThat(loginFrom(null, "ana", "ana12345").getStatusCode()).isEqualTo(HttpStatus.OK);
        }
    }

    @Test
    void twentyFailuresFromOneIp_blockThatIp_only() {
        for (int i = 0; i < 20; i++) {
            assertThat(loginFrom("203.0.113.7", "nobody" + i, "nope").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        }
        assertThat(loginFrom("203.0.113.7", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode())
                .isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(loginFrom("203.0.113.8", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void aForgedForwardedFor_doesNotChangeTheIp() {
        for (int i = 0; i < 20; i++) {
            loginFrom("203.0.113.7", "nobody" + i, "nope");
        }
        // The blocked client writes someone else's IP first; its proxy appends the real one: that one counts.
        assertThat(loginFrom("198.51.100.23, 203.0.113.7", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode())
                .isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        // And a client can't pass for the blocked one either.
        assertThat(loginFrom("203.0.113.7, 198.51.100.23", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    @Test
    void parallelWrongPasswords_getNoMoreTriesThanTheLimit() throws Exception {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");

        // All at once, each from its own IP: only 5 passwords are checked, the rest get 429 straight away.
        List<Integer> statuses = loginsInParallel(20, i -> "ana", i -> "198.51.100." + (i + 1));
        assertThat(statuses).filteredOn(s -> s == 401).hasSize(5);
        assertThat(statuses).filteredOn(s -> s == 429).hasSize(15);

        // Usernames that don't exist, all from one IP: 20 checked, the rest refused.
        statuses = loginsInParallel(30, i -> "nobody" + i, i -> "203.0.113.9");
        assertThat(statuses).filteredOn(s -> s == 401).hasSize(20);
        assertThat(statuses).filteredOn(s -> s == 429).hasSize(10);
    }

    @Test
    void ipv6_isLimitedPerSlash64() {
        for (int i = 0; i < 20; i++) {
            assertThat(loginFrom("2001:db8:7:7::" + Integer.toHexString(i + 1), "nobody" + i, "nope").getStatusCode())
                    .isEqualTo(HttpStatus.UNAUTHORIZED);
        }
        // Another address of that /64 doesn't start from zero; another /64 does.
        assertThat(loginFrom("2001:db8:7:7:ffff::1", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode())
                .isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(loginFrom("2001:db8:7:8::1", TRAINER_USERNAME, TRAINER_PASSWORD).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    /**
     * {@code n} logins sent at the same moment over their own connections (TestRestTemplate's pool
     * would send only 5 at a time); returns their status codes.
     */
    private List<Integer> loginsInParallel(int n, IntFunction<String> username, IntFunction<String> forwardedFor)
            throws Exception {
        ExecutorService senders = Executors.newFixedThreadPool(n);
        try (HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build()) {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                HttpRequest request = HttpRequest.newBuilder(URI.create(rest.getRootUri() + "/api/auth/login"))
                        .header("Content-Type", "application/json")
                        .header("X-Forwarded-For", forwardedFor.apply(i))
                        .POST(HttpRequest.BodyPublishers.ofString(
                                "{\"username\":\"" + username.apply(i) + "\",\"password\":\"nope-" + i + "\"}"))
                        .build();
                results.add(senders.submit(() -> {
                    go.await();
                    return client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
                }));
            }
            go.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get(60, TimeUnit.SECONDS));
            }
            return statuses;
        } finally {
            senders.shutdownNow();
        }
    }

    @Test
    void wrongCurrentPasswords_countLikeFailedLogins() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        String token = login("ana", "ana12345");

        for (int i = 0; i < 5; i++) {
            assertThat(post("/api/auth/change-password", Map.of("currentPassword", "nope-" + i, "newPassword", "nuevaClave1"), token)
                    .getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        }
        assertThat(post("/api/auth/change-password", Map.of("currentPassword", "ana12345", "newPassword", "nuevaClave1"), token)
                .getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(loginFrom(null, "ana", "ana12345").getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
    }
}
