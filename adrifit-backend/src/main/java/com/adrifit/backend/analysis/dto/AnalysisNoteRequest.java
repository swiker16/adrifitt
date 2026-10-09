package com.adrifit.backend.analysis.dto;

import jakarta.validation.constraints.Size;

/** Trainer's internal note on its own, without marking the analysis as reviewed (empty = no note). */
public record AnalysisNoteRequest(
        @Size(max = 2000, message = "La nota interna no puede pasar de 2000 caracteres")
        String trainerInternalNote
) {
}
