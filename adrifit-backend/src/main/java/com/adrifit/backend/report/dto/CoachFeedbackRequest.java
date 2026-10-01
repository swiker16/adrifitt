package com.adrifit.backend.report.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CoachFeedbackRequest(
        @NotBlank(message = "Escribe tu feedback")
        @Size(max = 1000, message = "El feedback no puede superar los 1000 caracteres")
        String coachFeedback
) {
}
