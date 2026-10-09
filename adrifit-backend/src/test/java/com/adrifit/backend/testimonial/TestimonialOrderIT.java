package com.adrifit.backend.testimonial;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** "Revisar antes de publicar", order on the landing and the featured review (screen 36). */
class TestimonialOrderIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void approvalOff_newReviewsGoStraightToTheLanding_andEachSpaceKeepsItsOwnSetting() {
        String trainer = trainerToken();
        assertThat(get("/api/testimonials/settings", trainer).getBody()).containsEntry("requireApproval", true);
        assertThat(get("/api/testimonials/settings", null).getStatusCode()).isIn(HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN);

        ResponseEntity<Map<String, Object>> off = put("/api/testimonials/settings", Map.of("requireApproval", false), trainer);
        assertThat(off.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(off.getBody()).containsEntry("requireApproval", false);
        assertThat(get("/api/testimonials/settings", trainer).getBody()).containsEntry("requireApproval", false);
        // The test trainer has his own value (still on) and changing it does not touch the real one.
        String test = testTrainerToken();
        assertThat(get("/api/testimonials/settings", test).getBody()).containsEntry("requireApproval", true);
        put("/api/testimonials/settings", Map.of("requireApproval", true), test);
        assertThat(get("/api/testimonials/settings", trainer).getBody()).containsEntry("requireApproval", false);

        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        ResponseEntity<Map<String, Object>> created = post("/api/testimonials/me",
                Map.of("rating", 5, "content", "Publicada al momento sin revisar"), login("ana", "ana12345"));
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("visible", true).containsEntry("pending", false);
        assertThat(getList("/api/public/testimonials", null).getBody()).hasSize(1);
        assertThat(((Number) get("/api/dashboard/trainer", trainer).getBody().get("pendingTestimonials")).longValue()).isZero();

        // Back on: the next one waits again.
        put("/api/testimonials/settings", Map.of("requireApproval", true), trainer);
        createClient(trainer, "bea", "bea@mail.com", "bea12345");
        ResponseEntity<Map<String, Object>> waiting = post("/api/testimonials/me",
                Map.of("rating", 4, "content", "Esta espera a que la publiques"), login("bea", "bea12345"));
        assertThat(waiting.getBody()).containsEntry("visible", false).containsEntry("pending", true);
        assertThat(getList("/api/public/testimonials", null).getBody()).hasSize(1);
    }

    @Test
    void trainerOrdersAndFeatures_andTheLandingFollows() {
        String trainer = trainerToken();
        Long a = review(createClient(trainer, "ana", "ana@mail.com", "ana12345"), "Ana A.", true, "2026-01-01 10:00:00");
        Long b = review(createClient(trainer, "bea", "bea@mail.com", "bea12345"), "Bea B.", true, "2026-02-01 10:00:00");
        Long c = review(createClient(trainer, "carla", "carla@mail.com", "carla123"), "Carla C.", true, "2026-03-01 10:00:00");
        Long hidden = review(createClient(trainer, "dani", "dani@mail.com", "dani1234"), "Dani D.", false, "2026-04-01 10:00:00");

        // Not ordered yet: newest first.
        assertThat(landingIds()).containsExactly(c, b, a);

        ResponseEntity<List<Map<String, Object>>> ordered = patchList("/api/testimonials/order", Map.of("ids", List.of(a, c, b)), trainer);
        assertThat(ordered.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(ordered.getBody()).hasSize(4);
        assertThat(landingIds()).containsExactly(a, c, b);
        assertThat(byId(ordered.getBody(), c).get("position")).isEqualTo(2);

        // Featured goes first; only one at a time.
        ResponseEntity<List<Map<String, Object>>> pinned = patchList("/api/testimonials/" + b + "/pinned", Map.of("pinned", true), trainer);
        assertThat(pinned.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(byId(pinned.getBody(), b).get("pinned")).isEqualTo(true);
        assertThat(landingIds()).containsExactly(b, a, c);
        assertThat(getList("/api/public/testimonials", null).getBody().get(0).get("pinned")).isEqualTo(true);
        patchList("/api/testimonials/" + c + "/pinned", Map.of("pinned", true), trainer);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE pinned = TRUE")).isEqualTo(1);
        assertThat(landingIds()).containsExactly(c, a, b);

        // A hidden one can't be featured, and hiding the featured one takes it off.
        assertThat(patchStatus("/api/testimonials/" + hidden + "/pinned", Map.of("pinned", true), trainer))
                .isEqualTo(HttpStatus.CONFLICT);
        ResponseEntity<Map<String, Object>> hide = patch("/api/testimonials/" + c + "/visibility", Map.of("visible", false), trainer);
        assertThat(hide.getBody()).containsEntry("pinned", false).containsEntry("visible", false);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE pinned = TRUE")).isZero();
        assertThat(landingIds()).containsExactly(a, b);

        // Unpin works too.
        patchList("/api/testimonials/" + a + "/pinned", Map.of("pinned", true), trainer);
        patchList("/api/testimonials/" + a + "/pinned", Map.of("pinned", false), trainer);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE pinned = TRUE")).isZero();

        // Clients cannot order or feature.
        assertThat(patchStatus("/api/testimonials/order", Map.of("ids", List.of(b, a)), login("ana", "ana12345")))
                .isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void testTrainer_cannotOrderOrFeatureRealReviews() {
        String trainer = trainerToken();
        Long real = review(createClient(trainer, "ana", "ana@mail.com", "ana12345"), "Ana A.", true, "2026-01-01 10:00:00");
        String test = testTrainerToken();
        Long sandboxReview = review(createClient(test, "prueba", "prueba@mail.com", "prueba123"), "Prueba P.", true, "2026-02-01 10:00:00");

        assertThat(patchStatus("/api/testimonials/order", Map.of("ids", List.of(real)), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(patchStatus("/api/testimonials/order", Map.of("ids", List.of(sandboxReview, real)), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(patchStatus("/api/testimonials/" + real + "/pinned", Map.of("pinned", true), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE pinned = TRUE OR display_order <> 0")).isZero();

        // Featuring in the test space does not unpin the real one.
        patchList("/api/testimonials/" + real + "/pinned", Map.of("pinned", true), trainer);
        ResponseEntity<List<Map<String, Object>>> own = patchList("/api/testimonials/" + sandboxReview + "/pinned", Map.of("pinned", true), test);
        assertThat(own.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(own.getBody()).hasSize(1);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE pinned = TRUE")).isEqualTo(2);
        // The landing only shows the real space.
        assertThat(landingIds()).containsExactly(real);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private Long review(Long clientId, String author, boolean visible, String createdAt) {
        jdbc.update("INSERT INTO testimonials (client_id, author_name, rating, content, visible, reviewed_at, created_at) "
                + "VALUES (?, ?, 5, 'Una reseña de prueba', ?, CURRENT_TIMESTAMP, CAST(? AS TIMESTAMP))", clientId, author, visible, createdAt);
        return jdbc.queryForObject("SELECT id FROM testimonials WHERE client_id = ?", Long.class, clientId);
    }

    private List<Long> landingIds() {
        return getList("/api/public/testimonials", null).getBody().stream()
                .map(m -> ((Number) m.get("id")).longValue()).toList();
    }

    private static Map<String, Object> byId(List<Map<String, Object>> list, Long id) {
        return list.stream().filter(m -> ((Number) m.get("id")).longValue() == id).findFirst().orElseThrow();
    }

    private org.springframework.http.HttpStatusCode patchStatus(String url, Object body, String token) {
        return rest.exchange(url, HttpMethod.PATCH, entity(body, token), String.class).getStatusCode();
    }

    private ResponseEntity<List<Map<String, Object>>> patchList(String url, Object body, String token) {
        return rest.exchange(url, HttpMethod.PATCH, entity(body, token), LIST);
    }

    private String testTrainerToken() {
        if (jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE username = ?", Integer.class, TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }
}
