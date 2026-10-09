package com.adrifit.backend.lead.controller;

import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService.CreateRequest;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService.TemplateAdmin;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService.TemplateRequest;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * The trainer views and edits his initial questionnaires (Básico, Premium mujer, Premium hombre) and
 * creates or deletes extra ones.
 */
@RestController
@PreAuthorize("hasRole('TRAINER')")
public class QuestionnaireTemplateController {

    private final QuestionnaireTemplateService service;

    public QuestionnaireTemplateController(QuestionnaireTemplateService service) {
        this.service = service;
    }

    @GetMapping("/api/questionnaires")
    public ResponseEntity<List<TemplateAdmin>> findAll() {
        return ResponseEntity.ok(service.admin());
    }

    @GetMapping("/api/questionnaires/{id}")
    public ResponseEntity<TemplateAdmin> findOne(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.admin(id));
    }

    @PutMapping("/api/questionnaires/{id}")
    public ResponseEntity<TemplateAdmin> update(@PathVariable("id") String id, @RequestBody TemplateRequest request) {
        return ResponseEntity.ok(service.update(id, request));
    }

    @PostMapping("/api/questionnaires")
    public ResponseEntity<TemplateAdmin> create(@RequestBody CreateRequest request) {
        return ResponseEntity.status(org.springframework.http.HttpStatus.CREATED).body(service.create(request));
    }

    @DeleteMapping("/api/questionnaires/{id}")
    public ResponseEntity<Void> delete(@PathVariable("id") String id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    /** Restores the original questionnaire. */
    @DeleteMapping("/api/questionnaires/{id}/custom")
    public ResponseEntity<TemplateAdmin> reset(@PathVariable("id") String id) {
        return ResponseEntity.ok(service.reset(id));
    }
}
