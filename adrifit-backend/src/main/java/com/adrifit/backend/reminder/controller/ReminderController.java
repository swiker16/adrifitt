package com.adrifit.backend.reminder.controller;

import com.adrifit.backend.reminder.dto.ReminderDtos.ReminderRequest;
import com.adrifit.backend.reminder.dto.ReminderDtos.ReminderResponse;
import com.adrifit.backend.reminder.service.ReminderService;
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

/** The client's reminders, and the two buttons of their notifications. */
@RestController
public class ReminderController {

    private final ReminderService service;

    public ReminderController(ReminderService service) {
        this.service = service;
    }

    @GetMapping("/api/client/reminders")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<List<ReminderResponse>> mine() {
        return ResponseEntity.ok(service.mine());
    }

    @PostMapping("/api/client/reminders")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<ReminderResponse> create(@Valid @RequestBody ReminderRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(request));
    }

    @PutMapping("/api/client/reminders/{id}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<ReminderResponse> update(@PathVariable Long id, @Valid @RequestBody ReminderRequest request) {
        return ResponseEntity.ok(service.update(id, request));
    }

    @DeleteMapping("/api/client/reminders/{id}")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    /**
     * "Posponer" of a notification: the service worker calls it in the background, without a session (the
     * URL carries the notification's one-off token). Always 204: it says nothing about the token.
     */
    @GetMapping("/api/public/reminders/{token}/snooze")
    public ResponseEntity<Void> snooze(@PathVariable String token) {
        service.snooze(token);
        return ResponseEntity.noContent().build();
    }

    /** "Hecho" of a notification (same as above). */
    @GetMapping("/api/public/reminders/{token}/done")
    public ResponseEntity<Void> done(@PathVariable String token) {
        service.done(token);
        return ResponseEntity.noContent().build();
    }
}
