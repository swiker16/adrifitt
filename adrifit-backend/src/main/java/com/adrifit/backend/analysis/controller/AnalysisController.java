package com.adrifit.backend.analysis.controller;

import com.adrifit.backend.analysis.dto.AnalysisNoteRequest;
import com.adrifit.backend.analysis.dto.AnalysisResponse;
import com.adrifit.backend.analysis.dto.ReviewAnalysisRequest;
import com.adrifit.backend.analysis.dto.UploadAnalysisRequest;
import com.adrifit.backend.analysis.service.AnalysisService;
import jakarta.validation.Valid;
import java.io.InputStream;
import java.net.URI;
import java.time.Clock;
import java.util.List;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
public class AnalysisController {

    private final AnalysisService service;
    private final Clock clock;

    public AnalysisController(AnalysisService service, Clock clock) {
        this.clock = clock;
        this.service = service;
    }

    // ── CLIENT endpoints ──────────────────────────────────────────────────

    @PostMapping(value = "/api/client/analyses", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<AnalysisResponse> upload(
            @RequestParam(value = "title", required = false) String title,
            @RequestParam(value = "analysisDate", required = false) String analysisDate,
            @RequestParam(value = "clientComment", required = false) String clientComment,
            @RequestParam(value = "file", required = false) MultipartFile file,
            @RequestParam(value = "photos", required = false) List<MultipartFile> photos) {
        // Either the lab's PDF ("file") or photos of the paper sheets ("photos", joined into one PDF).
        List<MultipartFile> sentPhotos = photos == null ? List.of()
                : photos.stream().filter(p -> p != null && !p.isEmpty()).toList();
        boolean hasFile = file != null && !file.isEmpty();
        if (hasFile && !sentPhotos.isEmpty()) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "Envía el PDF o las fotos, no los dos a la vez.");
        }
        // Checked here (not by Spring) so the client reads exactly what is missing.
        if (!hasFile && photos != null && !photos.isEmpty() && sentPhotos.isEmpty()) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "No se han recibido las fotos. Vuelve a hacerlas e inténtalo de nuevo.");
        }
        if (!hasFile && sentPhotos.isEmpty()) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "No se ha recibido el archivo. Vuelve a seleccionar el PDF (si está en iCloud, espera a que se descargue) e inténtalo de nuevo.");
        }
        if (title == null || title.isBlank()) {
            throw new com.adrifit.backend.common.exception.BusinessException("Ponle un título a la analítica.");
        }
        java.time.LocalDate date;
        try {
            date = java.time.LocalDate.parse(analysisDate == null ? "" : analysisDate.trim());
        } catch (java.time.format.DateTimeParseException e) {
            throw new com.adrifit.backend.common.exception.BusinessException(
                    "La fecha de la analítica no es válida. Elígela de nuevo en el calendario.");
        }
        if (date.isAfter(java.time.LocalDate.now(clock))) {
            throw new com.adrifit.backend.common.exception.BusinessException("La fecha de la analítica no puede ser futura.");
        }
        UploadAnalysisRequest request = new UploadAnalysisRequest(title.trim(), date, clientComment);
        AnalysisResponse response = hasFile
                ? service.uploadForCurrentClient(request, file)
                : service.uploadPhotosForCurrentClient(request, sentPhotos);
        return ResponseEntity.created(URI.create("/api/client/analyses/" + response.id())).body(response);
    }

    @GetMapping("/api/client/analyses")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<List<AnalysisResponse>> listMine() {
        return ResponseEntity.ok(service.getMyAnalyses());
    }

    @GetMapping("/api/client/analyses/{id}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<AnalysisResponse> getMine(@PathVariable Long id) {
        return ResponseEntity.ok(service.getMyAnalysis(id));
    }

    @GetMapping("/api/client/analyses/{id}/content")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<InputStreamResource> getContentClient(
            @PathVariable Long id,
            @RequestParam(value = "disposition", defaultValue = "inline") String disposition) {
        InputStream stream = service.getContentForClient(id);
        return buildPdfResponse(stream, disposition);
    }

    @DeleteMapping("/api/client/analyses/{id}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<Void> deleteMine(@PathVariable Long id) {
        service.deleteMyAnalysis(id);
        return ResponseEntity.noContent().build();
    }

    // ── TRAINER endpoints ─────────────────────────────────────────────────

    @GetMapping("/api/clients/{clientId}/analyses")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<AnalysisResponse>> listForClient(@PathVariable Long clientId) {
        return ResponseEntity.ok(service.getAnalysesForClient(clientId));
    }

    @GetMapping("/api/analyses/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<AnalysisResponse> getForTrainer(@PathVariable Long id) {
        return ResponseEntity.ok(service.getAnalysisForTrainer(id));
    }

    @GetMapping("/api/analyses/{id}/content")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<InputStreamResource> getContentTrainer(
            @PathVariable Long id,
            @RequestParam(value = "disposition", defaultValue = "inline") String disposition) {
        InputStream stream = service.getContentForTrainer(id);
        return buildPdfResponse(stream, disposition);
    }

    @PatchMapping("/api/analyses/{id}/review")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<AnalysisResponse> review(
            @PathVariable Long id,
            @Valid @RequestBody(required = false) ReviewAnalysisRequest request) {
        ReviewAnalysisRequest req = request != null ? request : new ReviewAnalysisRequest(null, null);
        return ResponseEntity.ok(service.review(id, req));
    }

    /** Saves the internal note without marking the analysis as reviewed (empty = no note). */
    @PatchMapping("/api/analyses/{id}/note")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<AnalysisResponse> saveNote(
            @PathVariable Long id,
            @Valid @RequestBody AnalysisNoteRequest request) {
        return ResponseEntity.ok(service.saveNote(id, request));
    }

    @GetMapping("/api/analyses")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<AnalysisResponse>> listAll(
            @RequestParam(value = "status", required = false) com.adrifit.backend.analysis.domain.AnalysisStatus status) {
        return ResponseEntity.ok(service.findAllForTrainer(status));
    }

    @GetMapping("/api/analyses/pending-count")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<Long> pendingCount() {
        return ResponseEntity.ok(service.countPendingAnalyses());
    }

    // ── Helpers ───────────────────────────────────────────────────────────

    private ResponseEntity<InputStreamResource> buildPdfResponse(InputStream stream, String disposition) {
        String contentDisposition = "attachment".equals(disposition)
                ? "attachment; filename=\"analytic.pdf\""
                : "inline; filename=\"analytic.pdf\"";
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition)
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(new InputStreamResource(stream));
    }
}
