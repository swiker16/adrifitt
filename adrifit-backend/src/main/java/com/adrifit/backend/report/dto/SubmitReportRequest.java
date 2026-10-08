package com.adrifit.backend.report.dto;

import java.math.BigDecimal;

/**
 * Client check-in (multipart, besides its 4-6 photos and their poses): weight, optional comment and,
 * also optional, how the week went: energy 1-10 and diet / training adherence 0-100 %.
 */
public record SubmitReportRequest(
        BigDecimal weight,
        String comments,
        Integer energyLevel,
        Integer dietAdherence,
        Integer trainingAdherence
) {
}
