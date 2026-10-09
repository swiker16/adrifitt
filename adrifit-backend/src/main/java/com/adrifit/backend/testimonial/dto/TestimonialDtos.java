package com.adrifit.backend.testimonial.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;

public final class TestimonialDtos {

    private TestimonialDtos() {
    }

    public record CreateTestimonialRequest(
            @NotNull(message = "La valoración es obligatoria") @Min(1) @Max(5) Integer rating,
            @NotBlank(message = "Escribe tu reseña")
            @Size(min = 10, max = 1000, message = "La reseña debe tener entre 10 y 1000 caracteres") String content
    ) {
    }

    /** Public view (landing): no client id. Already in the trainer's order (featured first). */
    public record PublicTestimonial(Long id, String authorName, String planName, int rating, String content,
                                    boolean pinned, Instant createdAt) {
    }

    public record TestimonialResponse(
            Long id,
            Long clientId,
            String authorName,
            String planName,
            int rating,
            String content,
            boolean visible,
            /* Not decided by the trainer yet (hidden until it is published). */
            boolean pending,
            /* Featured: first on the landing. */
            boolean pinned,
            /* Order on the landing chosen by the trainer (0 = not ordered yet). */
            int position,
            Instant createdAt
    ) {
    }

    public record VisibilityRequest(@NotNull Boolean visible) {
    }

    public record PinRequest(@NotNull Boolean pinned) {
    }

    /** New order of the reviews on the landing: the ids from first to last. */
    public record OrderRequest(
            @NotNull(message = "Indica el orden") @Size(max = 500) List<@NotNull Long> ids
    ) {
    }

    /** Trainer setting: new reviews wait for approval (true, the default) or go straight to the landing. */
    public record TestimonialSettings(@NotNull Boolean requireApproval) {
    }
}
