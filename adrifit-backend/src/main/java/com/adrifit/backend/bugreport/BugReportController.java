package com.adrifit.backend.bugreport;

import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** "Reportar un error" from the app, for any signed-in user (trainer or client). */
@RestController
public class BugReportController {

    private final BugReportService service;

    public BugReportController(BugReportService service) {
        this.service = service;
    }

    @PostMapping(value = "/api/bug-reports", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Void> report(@RequestParam("description") String description,
                                       @RequestParam(value = "page", required = false) String page,
                                       @RequestParam(value = "userAgent", required = false) String userAgent,
                                       @RequestParam(value = "screen", required = false) String screen,
                                       @RequestParam(value = "standalone", required = false) String standalone,
                                       @RequestParam(value = "lastError", required = false) String lastError,
                                       @RequestParam(value = "screenshot", required = false) MultipartFile screenshot) {
        service.report(description, new BugReportService.Context(page, userAgent, screen, standalone, lastError), screenshot);
        return ResponseEntity.noContent().build();
    }
}
