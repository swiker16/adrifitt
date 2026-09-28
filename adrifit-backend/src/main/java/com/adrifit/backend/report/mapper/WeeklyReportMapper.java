package com.adrifit.backend.report.mapper;

import com.adrifit.backend.report.domain.WeeklyReport;
import com.adrifit.backend.report.dto.WeeklyReportResponse;
import org.springframework.stereotype.Component;

@Component
public class WeeklyReportMapper {

    private final com.fasterxml.jackson.databind.ObjectMapper json;

    public WeeklyReportMapper(com.fasterxml.jackson.databind.ObjectMapper json) {
        this.json = json;
    }

    /** Stored measurements in the order of the client's zones (women / men). */
    public java.util.List<WeeklyReportResponse.MeasureValue> measurements(WeeklyReport report) {
        java.util.Map<String, java.math.BigDecimal> values = readMeasurements(report.getMeasurementsJson());
        if (values.isEmpty()) {
            return java.util.List.of();
        }
        java.util.List<WeeklyReportResponse.MeasureValue> out = new java.util.ArrayList<>();
        java.util.Set<String> done = new java.util.HashSet<>();
        for (com.adrifit.backend.measure.BodyMeasures.Measure m : com.adrifit.backend.measure.BodyMeasures.forSex(report.getClient().getSex())) {
            if (values.containsKey(m.key())) {
                out.add(new WeeklyReportResponse.MeasureValue(m.key(), m.label(), values.get(m.key())));
                done.add(m.key());
            }
        }
        values.forEach((k, v) -> {
            if (!done.contains(k)) {
                out.add(new WeeklyReportResponse.MeasureValue(k, com.adrifit.backend.measure.BodyMeasures.label(k), v));
            }
        });
        return out;
    }

    public java.util.Map<String, java.math.BigDecimal> readMeasurements(String stored) {
        if (stored == null || stored.isBlank()) {
            return java.util.Map.of();
        }
        try {
            return json.readValue(stored, new com.fasterxml.jackson.core.type.TypeReference<java.util.LinkedHashMap<String, java.math.BigDecimal>>() {
            });
        } catch (Exception e) {
            return java.util.Map.of();
        }
    }

    public String writeMeasurements(java.util.Map<String, java.math.BigDecimal> values) {
        try {
            return values == null || values.isEmpty() ? null : json.writeValueAsString(values);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public WeeklyReportResponse toResponse(WeeklyReport report) {
        return toResponse(report, java.util.List.of());
    }

    public WeeklyReportResponse toResponse(WeeklyReport report,
                                           java.util.List<com.adrifit.backend.photo.dto.PhotoDtos.PhotoResponse> photos) {
        return new WeeklyReportResponse(
                report.getId(),
                report.getClient().getId(),
                report.getClient().getFirstName(),
                report.getClient().getLastName(),
                report.getWeight(),
                report.getWaist(),
                report.getBodyFat(),
                report.getEnergyLevel(),
                report.getDietAdherence(),
                report.getTrainingAdherence(),
                report.getComments(),
                report.getCoachFeedback(),
                report.getStatus(),
                report.getReviewedAt(),
                report.getCreatedAt(),
                report.getUpdatedAt(),
                photos,
                measurements(report)
        );
    }
}
