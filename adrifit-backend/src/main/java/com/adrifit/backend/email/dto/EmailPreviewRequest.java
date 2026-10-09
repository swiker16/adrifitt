package com.adrifit.backend.email.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** A custom e-mail as one client would receive it (POST /api/emails/preview); subject and body may still be empty. */
public record EmailPreviewRequest(
        @NotNull(message = "Elige un destinatario") Long clientId,
        @Size(max = 300) String subject,
        @Size(max = 10000) String body
) {
}
