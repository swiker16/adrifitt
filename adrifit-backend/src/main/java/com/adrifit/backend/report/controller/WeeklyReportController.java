package com.adrifit.backend.report.controller;

import com.adrifit.backend.report.dto.CoachFeedbackRequest;
import com.adrifit.backend.report.dto.CreateWeeklyReportRequest;
import com.adrifit.backend.report.dto.UpdateWeeklyReportRequest;
import com.adrifit.backend.report.dto.WeeklyReportResponse;
import com.adrifit.backend.report.service.WeeklyReportService;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class WeeklyReportController {

    private final WeeklyReportService reportService;
    private final com.adrifit.backend.report.upload.ReportPhotoUploadService photoUploads;

    public WeeklyReportController(WeeklyReportService reportService,
                                  com.adrifit.backend.report.upload.ReportPhotoUploadService photoUploads) {
        this.reportService = reportService;
        this.photoUploads = photoUploads;
    }

    /**
     * Client check-in: 4-7 photos ("files") with their pose ("poses", in the same order: FRONT, SIDE_RIGHT,
     * SIDE_LEFT, BACK or OTHER; a photo without one is OTHER), weight, an optional comment and, also optional,
     * energy (1-10) and diet / training adherence (0-100 %).
     */
    @PostMapping(value = "/api/reports", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<WeeklyReportResponse> createMine(
            @org.springframework.web.bind.annotation.RequestParam("weight") java.math.BigDecimal weight,
            @org.springframework.web.bind.annotation.RequestParam(value = "comments", required = false) String comments,
            @org.springframework.web.bind.annotation.RequestParam(value = "files", required = false)
            List<org.springframework.web.multipart.MultipartFile> files,
            @org.springframework.web.bind.annotation.RequestParam(value = "poses", required = false) List<String> poses,
            @org.springframework.web.bind.annotation.RequestParam(value = "energyLevel", required = false) Integer energyLevel,
            @org.springframework.web.bind.annotation.RequestParam(value = "dietAdherence", required = false) Integer dietAdherence,
            @org.springframework.web.bind.annotation.RequestParam(value = "trainingAdherence", required = false) Integer trainingAdherence,
            /** Plans with measurements: JSON {"cintura": 72.5, ...} in cm. */
            @org.springframework.web.bind.annotation.RequestParam(value = "measurements", required = false) String measurements,
            /** Photos already uploaded with POST /api/reports/uploads (they go before "files" in "poses"). */
            @org.springframework.web.bind.annotation.RequestParam(value = "uploads", required = false) List<Long> uploads) {
        WeeklyReportResponse created = reportService.submitForCurrentClient(
                new com.adrifit.backend.report.dto.SubmitReportRequest(weight, comments, energyLevel, dietAdherence, trainingAdherence),
                uploads, files, poses, parseMeasurements(measurements));
        return ResponseEntity.created(URI.create("/api/reports/" + created.id())).body(created);
    }

    /**
     * One photo of the check-in the client is filling in, uploaded as soon as it is taken: sending the
     * check-in then only carries its id ("uploads"). Not sent within 24 hours, it is deleted.
     */
    @PostMapping(value = "/api/reports/uploads", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<java.util.Map<String, Object>> uploadPhoto(
            @org.springframework.web.bind.annotation.RequestParam("file") org.springframework.web.multipart.MultipartFile file) {
        var u = photoUploads.upload(file);
        return ResponseEntity.status(org.springframework.http.HttpStatus.CREATED)
                .body(java.util.Map.of("id", u.getId(), "size", u.getFileSize()));
    }

    /** The client took that photo again or removed it before sending the check-in. */
    @org.springframework.web.bind.annotation.DeleteMapping("/api/reports/uploads/{id}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<Void> deleteUpload(@org.springframework.web.bind.annotation.PathVariable Long id) {
        photoUploads.deleteMine(id);
        return ResponseEntity.noContent().build();
    }

    /** What the client's check-in asks for (body measurements depend on the plan and sex). */
    @GetMapping("/api/reports/form")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<com.adrifit.backend.report.dto.ReportFormResponse> form() {
        return ResponseEntity.ok(reportService.formForCurrentClient());
    }

    private static java.util.Map<String, java.math.BigDecimal> parseMeasurements(String raw) {
        if (raw == null || raw.isBlank()) {
            return java.util.Map.of();
        }
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper().readValue(raw,
                    new com.fasterxml.jackson.core.type.TypeReference<java.util.LinkedHashMap<String, java.math.BigDecimal>>() {
                    });
        } catch (Exception e) {
            throw new com.adrifit.backend.common.exception.BusinessException("Las medidas no tienen un formato válido");
        }
    }

    @GetMapping("/api/reports/mine")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<List<WeeklyReportResponse>> findMine() {
        return ResponseEntity.ok(reportService.findByCurrentClient());
    }

    @GetMapping("/api/reports")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<WeeklyReportResponse>> findAll() {
        return ResponseEntity.ok(reportService.findAll());
    }

    @GetMapping("/api/reports/pending")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<WeeklyReportResponse>> findPending() {
        return ResponseEntity.ok(reportService.findPending());
    }

    @PostMapping("/api/clients/{clientId}/reports")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<WeeklyReportResponse> create(@PathVariable Long clientId,
                                                       @Valid @RequestBody CreateWeeklyReportRequest request) {
        WeeklyReportResponse created = reportService.create(clientId, request);
        return ResponseEntity.created(URI.create("/api/reports/" + created.id())).body(created);
    }

    @GetMapping("/api/clients/{clientId}/reports")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<List<WeeklyReportResponse>> findByClient(@PathVariable Long clientId) {
        return ResponseEntity.ok(reportService.findByClientId(clientId));
    }

    @GetMapping("/api/reports/{id}")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<WeeklyReportResponse> findById(@PathVariable Long id) {
        return ResponseEntity.ok(reportService.findById(id));
    }

    @PutMapping("/api/reports/{id}")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<WeeklyReportResponse> update(@PathVariable Long id,
                                                       @Valid @RequestBody UpdateWeeklyReportRequest request) {
        return ResponseEntity.ok(reportService.update(id, request));
    }

    @DeleteMapping("/api/reports/{id}")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        reportService.delete(id);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/api/reports/{id}/feedback")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<WeeklyReportResponse> setFeedback(@PathVariable Long id,
                                                            @Valid @RequestBody CoachFeedbackRequest request) {
        return ResponseEntity.ok(reportService.setCoachFeedback(id, request));
    }
}
