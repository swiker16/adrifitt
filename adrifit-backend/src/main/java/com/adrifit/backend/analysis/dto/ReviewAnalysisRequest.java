package com.adrifit.backend.analysis.dto;

import jakarta.validation.constraints.Size;

public record ReviewAnalysisRequest(
        @Size(max = 2000, message = "La nota interna no puede pasar de 2000 caracteres")
        String trainerInternalNote
) {
}
