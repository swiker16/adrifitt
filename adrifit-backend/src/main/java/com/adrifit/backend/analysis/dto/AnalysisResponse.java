package com.adrifit.backend.analysis.dto;

import com.adrifit.backend.analysis.domain.AnalysisStatus;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.time.LocalDate;

public record AnalysisResponse(
        Long id,
        Long clientId,
        String clientName,
        /* Trainer only: name of the client's active plan (left out when there is none, and for clients). */
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String clientPlanName,
        String title,
        LocalDate analysisDate,
        String clientComment,
        /* Trainer only: left out of the JSON when empty, so client responses never carry the key. */
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String trainerInternalNote,
        /* What the trainer tells the client on reviewing it: both see it. */
        String trainerComment,
        Instant uploadedAt,
        Instant reviewedAt,
        AnalysisStatus status,
        String originalFileName,
        String contentType,
        Long fileSize,
        /* Photos joined into the PDF (null when a PDF was uploaded). */
        Integer photoCount,
        String downloadUrl,
        String viewUrl
) {
}
