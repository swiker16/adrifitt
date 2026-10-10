package com.adrifit.backend.supplement.controller;

import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementNotesRequest;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementNotesResponse;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementRequest;
import com.adrifit.backend.supplement.dto.SupplementDtos.SupplementResponse;
import com.adrifit.backend.supplement.service.SupplementService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Supplementation: the trainer edits it in the client's file, the client reads it in its app. */
@RestController
public class SupplementController {

    private final SupplementService service;

    public SupplementController(SupplementService service) {
        this.service = service;
    }

    @GetMapping("/api/client/supplements")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<List<SupplementResponse>> mine() {
        return ResponseEntity.ok(service.mine());
    }

    @GetMapping("/api/client/supplements/notes")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<SupplementNotesResponse> myNotes() {
        return ResponseEntity.ok(service.myNotes());
    }

    @GetMapping("/api/clients/{clientId}/supplements/notes")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<SupplementNotesResponse> notes(@PathVariable Long clientId) {
        return ResponseEntity.ok(service.notesFor(clientId));
    }

    @PutMapping("/api/clients/{clientId}/supplements/notes")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<SupplementNotesResponse> saveNotes(@PathVariable Long clientId,
                                                             @Valid @RequestBody SupplementNotesRequest request) {
        return ResponseEntity.ok(service.saveNotes(clientId, request.notes()));
    }

    @GetMapping("/api/clients/{clientId}/supplements")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<SupplementResponse>> list(@PathVariable Long clientId) {
        return ResponseEntity.ok(service.listFor(clientId));
    }

    @PostMapping("/api/clients/{clientId}/supplements")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<SupplementResponse> create(@PathVariable Long clientId, @Valid @RequestBody SupplementRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(clientId, request));
    }

    @PutMapping("/api/clients/{clientId}/supplements/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<SupplementResponse> update(@PathVariable Long clientId, @PathVariable Long id,
                                                     @Valid @RequestBody SupplementRequest request) {
        return ResponseEntity.ok(service.update(clientId, id, request));
    }

    @DeleteMapping("/api/clients/{clientId}/supplements/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<Void> delete(@PathVariable Long clientId, @PathVariable Long id) {
        service.delete(clientId, id);
        return ResponseEntity.noContent().build();
    }
}
