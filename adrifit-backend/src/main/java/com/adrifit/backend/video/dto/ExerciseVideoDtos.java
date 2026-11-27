package com.adrifit.backend.video.dto;

import java.time.Instant;

public final class ExerciseVideoDtos {

    private ExerciseVideoDtos() {
    }

    /** A demonstration video (metadata only: the file is streamed through {@link VideoDtos.StreamLink}). */
    public record ExerciseVideoResponse(
            Long id,
            String exerciseName,
            String contentType,
            Long fileSize,
            Integer durationSeconds,
            Instant createdAt,
            Instant updatedAt
    ) {
    }

    /** What a routine exercise carries: enough for the "Ver vídeo" button, nothing is loaded until played. */
    public record DemoVideoRef(Long id, Integer durationSeconds) {
    }
}
