package com.adrifit.backend.email.dto;

/** The e-mail a client would receive: variables replaced and the AdriFitt template around it. */
public record EmailPreviewResponse(
        Long clientId,
        String toAddress,
        String toName,
        String subject,
        String htmlBody
) {
}
