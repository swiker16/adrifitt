package com.adrifit.backend.lead.controller;

import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.lead.dto.LeadDtos.ApproveRequest;
import com.adrifit.backend.lead.dto.LeadDtos.DecisionRequest;
import com.adrifit.backend.lead.dto.LeadDtos.LeadCounts;
import com.adrifit.backend.lead.dto.LeadDtos.LeadDetail;
import com.adrifit.backend.lead.dto.LeadDtos.LeadSummary;
import com.adrifit.backend.lead.dto.LeadDtos.NoteRequest;
import com.adrifit.backend.lead.dto.Questionnaire;
import com.adrifit.backend.lead.service.LeadService;
import jakarta.validation.Valid;
import java.util.List;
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

/** Trainer inbox of new client requests ("Solicitudes"). */
@RestController
@PreAuthorize("hasRole('TRAINER')")
public class LeadController {

    private final LeadService service;

    public LeadController(LeadService service) {
        this.service = service;
    }

    @GetMapping("/api/leads")
    public ResponseEntity<List<LeadSummary>> findAll(@RequestParam(value = "status", required = false) LeadStatus status) {
        return ResponseEntity.ok(service.findAll(status));
    }

    @GetMapping("/api/leads/counts")
    public ResponseEntity<LeadCounts> counts() {
        return ResponseEntity.ok(service.counts());
    }

    @GetMapping("/api/leads/{id}")
    public ResponseEntity<LeadDetail> findById(@PathVariable Long id) {
        return ResponseEntity.ok(service.findById(id));
    }

    @PostMapping("/api/leads/{id}/questionnaire")
    public ResponseEntity<LeadDetail> sendQuestionnaire(@PathVariable Long id,
                                                        @Valid @RequestBody(required = false) com.adrifit.backend.lead.dto.LeadDtos.SendQuestionnaireRequest request) {
        return ResponseEntity.ok(service.sendQuestionnaire(id, request == null ? null : request.message(),
                request == null ? null : request.template()));
    }

    /** Photos sent with the questionnaire (trainer only). */
    @GetMapping("/api/leads/{id}/photos/{photoId}/content")
    public ResponseEntity<org.springframework.core.io.Resource> photo(@PathVariable Long id, @PathVariable Long photoId) {
        var content = service.photo(id, photoId);
        return ResponseEntity.ok()
                .contentType(org.springframework.http.MediaType.parseMediaType(content.contentType()))
                .contentLength(content.size())
                // Not kept in the browser cache after logging out (like the progress photos).
                .header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "private, no-store")
                .body(content.resource());
    }

    @PostMapping("/api/leads/{id}/reject")
    public ResponseEntity<LeadDetail> reject(@PathVariable Long id, @Valid @RequestBody(required = false) DecisionRequest request) {
        return ResponseEntity.ok(service.reject(id, request == null ? null : request.message()));
    }

    @PostMapping("/api/leads/{id}/approve")
    public ResponseEntity<LeadDetail> approve(@PathVariable Long id, @Valid @RequestBody ApproveRequest request) {
        return ResponseEntity.ok(service.approve(id, request));
    }

    @PostMapping("/api/leads/{id}/resend-activation")
    public ResponseEntity<Void> resendActivation(@PathVariable Long id) {
        service.resendActivation(id);
        return ResponseEntity.noContent().build();
    }

    @PatchMapping("/api/leads/{id}/note")
    public ResponseEntity<LeadDetail> note(@PathVariable Long id, @Valid @RequestBody NoteRequest request) {
        return ResponseEntity.ok(service.updateNote(id, request.note()));
    }

    @DeleteMapping("/api/leads/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    /** Where the initial questionnaire of a client is: not sent, waiting, out of date or answered. */
    @GetMapping("/api/clients/{clientId}/questionnaire/status")
    public ResponseEntity<com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus> questionnaireStatus(@PathVariable Long clientId) {
        return ResponseEntity.ok(service.clientQuestionnaireStatus(clientId));
    }

    /** Sends (or sends again, with a new link) the initial questionnaire to a client. */
    @PostMapping("/api/clients/{clientId}/questionnaire")
    public ResponseEntity<com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus> sendToClient(
            @PathVariable Long clientId, @jakarta.validation.Valid @org.springframework.web.bind.annotation.RequestBody
            com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireRequest request) {
        return ResponseEntity.ok(service.sendToClient(clientId, request.template(), request.sex()));
    }

    /** Initial questionnaire of a client who came through a request (204 if none). */
    @GetMapping("/api/clients/{clientId}/questionnaire")
    public ResponseEntity<com.adrifit.backend.lead.dto.QuestionnaireView> questionnaireOfClient(@PathVariable Long clientId) {
        com.adrifit.backend.lead.dto.QuestionnaireView q = service.questionnaireOfClient(clientId);
        return q == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(q);
    }
}
