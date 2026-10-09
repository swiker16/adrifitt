package com.adrifit.backend.lead.controller;

import com.adrifit.backend.auth.dto.AuthResponse;
import com.adrifit.backend.auth.service.AccountActivationService;
import com.adrifit.backend.lead.dto.LeadDtos.ActivateRequest;
import com.adrifit.backend.lead.dto.LeadDtos.ActivationInfo;
import com.adrifit.backend.lead.dto.LeadDtos.ContactRequest;
import com.adrifit.backend.lead.dto.LeadDtos.QuestionnaireInfo;
import com.adrifit.backend.lead.dto.Questionnaire;
import com.adrifit.backend.lead.service.LeadService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Endpoints for people who are not clients yet (no login): contact, questionnaire, activation. */
@RestController
@RequestMapping("/api/public")
public class PublicLeadController {

    private final LeadService leadService;
    private final AccountActivationService activationService;

    public PublicLeadController(LeadService leadService, AccountActivationService activationService) {
        this.leadService = leadService;
        this.activationService = activationService;
    }

    /**
     * Limited per IP: the connection's, or the one the reverse proxy reports
     * (server.forward-headers-strategy), never a header as sent by the browser.
     */
    @PostMapping("/leads")
    public ResponseEntity<Map<String, String>> contact(@Valid @RequestBody ContactRequest request, HttpServletRequest http) {
        leadService.submitContact(request, http.getRemoteAddr());
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(Map.of("status", "received"));
    }

    @GetMapping("/questionnaire/{token}")
    public ResponseEntity<QuestionnaireInfo> questionnaire(@PathVariable String token) {
        return ResponseEntity.ok(leadService.questionnaireInfo(token));
    }

    @PostMapping(value = "/questionnaire/{token}", consumes = org.springframework.http.MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<Void> submitQuestionnaire(@PathVariable String token, @Valid @RequestBody Questionnaire answers) {
        leadService.submitQuestionnaire(token, answers, java.util.List.of(), java.util.List.of());
        return ResponseEntity.noContent().build();
    }

    /**
     * Answers (JSON part "questionnaire") plus up to 6 photos (parts "photos") and the slot of each one
     * (fields "poses", in the same order: FRONT, SIDE, BACK or OTHER; a photo without one is OTHER).
     */
    @PostMapping(value = "/questionnaire/{token}", consumes = org.springframework.http.MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Void> submitQuestionnaireWithPhotos(
            @PathVariable String token,
            @Valid @org.springframework.web.bind.annotation.RequestPart("questionnaire") Questionnaire answers,
            @org.springframework.web.bind.annotation.RequestPart(value = "photos", required = false)
            java.util.List<org.springframework.web.multipart.MultipartFile> photos,
            @org.springframework.web.bind.annotation.RequestParam(value = "poses", required = false) java.util.List<String> poses) {
        leadService.submitQuestionnaire(token, answers, photos, poses);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/activation/{token}")
    public ResponseEntity<ActivationInfo> activation(@PathVariable String token) {
        return ResponseEntity.ok(activationService.info(token));
    }

    /** Sets the password and signs the new client in. */
    @PostMapping("/activation/{token}")
    public ResponseEntity<AuthResponse> activate(@PathVariable String token, @Valid @RequestBody ActivateRequest request) {
        return ResponseEntity.ok(activationService.activate(token, request.password()));
    }
}
