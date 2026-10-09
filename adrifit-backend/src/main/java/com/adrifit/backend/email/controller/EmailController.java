package com.adrifit.backend.email.controller;

import com.adrifit.backend.email.dto.EmailPreviewRequest;
import com.adrifit.backend.email.dto.EmailPreviewResponse;
import com.adrifit.backend.email.dto.EmailResponse;
import com.adrifit.backend.email.dto.SendEmailRequest;
import com.adrifit.backend.email.service.EmailService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/emails")
@PreAuthorize("hasRole('TRAINER')")
public class EmailController {

    private final EmailService emailService;

    public EmailController(EmailService emailService) {
        this.emailService = emailService;
    }

    @GetMapping
    public ResponseEntity<List<EmailResponse>> findAll(@RequestParam(required = false) Long clientId) {
        return ResponseEntity.ok(emailService.findAll(clientId));
    }

    /** How e-mails go out now: "test" (kept in the outbox, not sent) or "smtp". */
    @GetMapping("/mode")
    public ResponseEntity<java.util.Map<String, String>> mode() {
        return ResponseEntity.ok(java.util.Map.of("mode", emailService.mode()));
    }

    @GetMapping("/{id}")
    public ResponseEntity<EmailResponse> findById(@PathVariable Long id) {
        return ResponseEntity.ok(emailService.findById(id));
    }

    @PostMapping
    public ResponseEntity<List<EmailResponse>> send(@Valid @RequestBody SendEmailRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(emailService.sendCustom(request));
    }

    /** The custom e-mail as one client would receive it (nothing is stored or sent). */
    @PostMapping("/preview")
    public ResponseEntity<EmailPreviewResponse> preview(@Valid @RequestBody EmailPreviewRequest request) {
        return ResponseEntity.ok(emailService.preview(request));
    }

    /** Sends a FAILED e-mail again. */
    @PostMapping("/{id}/retry")
    public ResponseEntity<EmailResponse> retry(@PathVariable Long id) {
        return ResponseEntity.ok(emailService.retry(id));
    }
}
