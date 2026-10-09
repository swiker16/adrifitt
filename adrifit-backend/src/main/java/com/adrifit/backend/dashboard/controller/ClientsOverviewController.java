package com.adrifit.backend.dashboard.controller;

import com.adrifit.backend.dashboard.dto.ClientOverviewItem;
import com.adrifit.backend.dashboard.service.ClientsOverview;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Summary of every client for the trainer's client list (mockup 20). */
@RestController
@RequestMapping("/api/clients")
@PreAuthorize("hasRole('TRAINER')")
public class ClientsOverviewController {

    private final ClientsOverview overview;

    public ClientsOverviewController(ClientsOverview overview) {
        this.overview = overview;
    }

    @GetMapping("/overview")
    public ResponseEntity<List<ClientOverviewItem>> overview() {
        return ResponseEntity.ok(overview.overview());
    }
}
