package com.adrifit.backend.analysis.dto;

import jakarta.validation.constraints.Size;

/**
 * Marks a blood test as reviewed. Both texts are optional: null keeps what was saved, empty removes it.
 * trainerInternalNote is only for the trainer; trainerComment is what the client reads.
 */
public record ReviewAnalysisRequest(
        @Size(max = 2000, message = "La nota interna no puede superar los 2000 caracteres")
        String trainerInternalNote,
        @Size(max = 2000, message = "El comentario para el cliente no puede superar los 2000 caracteres")
        String trainerComment
) {
}
