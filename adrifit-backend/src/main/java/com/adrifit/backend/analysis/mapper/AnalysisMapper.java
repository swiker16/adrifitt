package com.adrifit.backend.analysis.mapper;

import com.adrifit.backend.analysis.domain.ClientAnalysis;
import com.adrifit.backend.analysis.dto.AnalysisResponse;
import org.springframework.stereotype.Component;

@Component
public class AnalysisMapper {

    /** Client view: the trainer's internal note is never sent to the client. */
    public AnalysisResponse toClientResponse(ClientAnalysis a, String baseUrl) {
        return toResponse(a, baseUrl, null, null, null);
    }

    /** Trainer view, with the internal note, the client's name and active plan. */
    public AnalysisResponse toTrainerResponse(ClientAnalysis a, String baseUrl, String clientName, String clientPlanName) {
        return toResponse(a, baseUrl, clientName, clientPlanName, a.getTrainerInternalNote());
    }

    private AnalysisResponse toResponse(ClientAnalysis a, String baseUrl, String clientName, String clientPlanName,
                                        String internalNote) {
        String downloadUrl = baseUrl + "/content?disposition=attachment";
        String viewUrl = baseUrl + "/content";
        return new AnalysisResponse(
                a.getId(),
                a.getClientId(),
                clientName,
                clientPlanName,
                a.getTitle(),
                a.getAnalysisDate(),
                a.getClientComment(),
                internalNote,
                a.getTrainerComment(),
                a.getUploadedAt(),
                a.getReviewedAt(),
                a.getStatus(),
                a.getOriginalFileName(),
                a.getContentType(),
                a.getFileSize(),
                a.getPhotoCount(),
                downloadUrl,
                viewUrl
        );
    }
}
