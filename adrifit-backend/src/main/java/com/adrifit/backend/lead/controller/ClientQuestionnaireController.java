package com.adrifit.backend.lead.controller;

import com.adrifit.backend.lead.dto.LeadDtos.QuestionnaireLink;
import com.adrifit.backend.lead.service.LeadService;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** The client's own initial questionnaire, when the trainer sent him one he hasn't answered yet. */
@RestController
@PreAuthorize("hasRole('CLIENT')")
public class ClientQuestionnaireController {

    private final LeadService service;

    public ClientQuestionnaireController(LeadService service) {
        this.service = service;
    }

    @GetMapping("/api/client/questionnaire/pending")
    public ResponseEntity<Map<String, Boolean>> pending() {
        return ResponseEntity.ok(Map.of("pending", service.myQuestionnairePending()));
    }

    /** A link to answer it now (the one in the email stops working). */
    @PostMapping("/api/client/questionnaire/link")
    public ResponseEntity<QuestionnaireLink> link() {
        return ResponseEntity.ok(service.myQuestionnaireLink());
    }
}
