package com.adrifit.backend.testimonial;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

class TestimonialIT extends AbstractIntegrationTest {

    @Test
    void clientPublishesOnce_andItWaitsHiddenUntilTheTrainerApprovesIt() {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");

        assertThat(get("/api/testimonials/me", client).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        ResponseEntity<Map<String, Object>> created = post("/api/testimonials/me",
                Map.of("rating", 5, "content", "El mejor entrenador que he tenido"), client);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody().get("authorName")).isEqualTo("Test U.");
        assertThat(created.getBody().get("planName")).isEqualTo("Premium");
        // Hidden until the trainer approves it.
        assertThat(created.getBody().get("visible")).isEqualTo(false);
        assertThat(created.getBody().get("pending")).isEqualTo(true);
        assertThat(count("SELECT COUNT(*) FROM testimonials WHERE visible = FALSE AND reviewed_at IS NULL")).isEqualTo(1);
        assertThat(get("/api/testimonials/me", client).getBody().get("pending")).isEqualTo(true);

        ResponseEntity<Map<String, Object>> second = post("/api/testimonials/me",
                Map.of("rating", 4, "content", "Intento publicar otra reseña"), client);
        assertThat(second.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // Not on the public landing (no token) yet; the trainer sees it as pending, with the menu badge.
        assertThat(getList("/api/public/testimonials", null).getBody()).isEmpty();
        List<Map<String, Object>> forTrainer = getList("/api/testimonials", trainer).getBody();
        assertThat(forTrainer).hasSize(1);
        assertThat(forTrainer.get(0).get("pending")).isEqualTo(true);
        assertThat(((Number) get("/api/dashboard/trainer", trainer).getBody().get("pendingTestimonials")).longValue())
                .isEqualTo(1);

        // Trainer cannot write reviews, but approves this one: now it is on the landing.
        assertThat(post("/api/testimonials/me", Map.of("rating", 5, "content", "Soy el entrenador"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        Long id = ((Number) created.getBody().get("id")).longValue();
        ResponseEntity<Map<String, Object>> approved = patch("/api/testimonials/" + id + "/visibility", Map.of("visible", true), trainer);
        assertThat(approved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(approved.getBody().get("visible")).isEqualTo(true);
        assertThat(approved.getBody().get("pending")).isEqualTo(false);
        assertThat(((Number) get("/api/dashboard/trainer", trainer).getBody().get("pendingTestimonials")).longValue())
                .isZero();

        ResponseEntity<List<Map<String, Object>>> landing = getList("/api/public/testimonials", null);
        assertThat(landing.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(landing.getBody()).hasSize(1);
        assertThat(landing.getBody().get(0)).doesNotContainKey("clientId");

        // Hiding it again takes it off the landing; it stays decided (not pending).
        ResponseEntity<Map<String, Object>> hidden = patch("/api/testimonials/" + id + "/visibility", Map.of("visible", false), trainer);
        assertThat(hidden.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(hidden.getBody().get("pending")).isEqualTo(false);
        assertThat(getList("/api/public/testimonials", null).getBody()).isEmpty();
        assertThat(get("/api/testimonials/me", client).getBody()).containsEntry("visible", false).containsEntry("pending", false);
    }

    @Test
    void decidedReview_isNotPending_andStaysOnTheLanding() {
        // A row with reviewed_at, like the ones V26 marks as decided (V26TestimonialsNeedApprovalTest
        // checks the migration itself).
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        jdbc.update("INSERT INTO testimonials (client_id, author_name, rating, content, visible, reviewed_at, created_at) "
                + "VALUES (?, 'Ana T.', 5, 'Reseña de antes de la aprobación', TRUE, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)", clientId);

        assertThat(getList("/api/public/testimonials", null).getBody()).hasSize(1);
        assertThat(getList("/api/testimonials", trainer).getBody().get(0).get("pending")).isEqualTo(false);
    }

    @Test
    void invalidRating_isRejected() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        assertThat(post("/api/testimonials/me", Map.of("rating", 6, "content", "Rating fuera de rango"),
                login("ana", "ana12345")).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
    }
}
