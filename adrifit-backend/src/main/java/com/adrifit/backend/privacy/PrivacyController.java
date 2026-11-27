package com.adrifit.backend.privacy;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import com.adrifit.backend.privacy.PrivacyDtos.AcceptRequest;
import com.adrifit.backend.privacy.PrivacyDtos.DeletionRequest;
import com.adrifit.backend.privacy.PrivacyDtos.LegalInfo;
import com.adrifit.backend.privacy.PrivacyDtos.PrivacyStatus;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * GDPR: public data of the controller for the legal pages, and the client's own rights from the app
 * (accept the policy, download his data, ask to delete it).
 */
@RestController
public class PrivacyController {

    /** Each export streams every photo and video: a few per hour are plenty. */
    private static final int EXPORTS_PER_HOUR = 3;

    private final PrivacyService privacy;
    private final DataExportService exports;
    private final ClientService clients;
    private final Clock clock;
    private final SlidingWindowLimiter exportLimiter;

    public PrivacyController(PrivacyService privacy, DataExportService exports, ClientService clients, Clock clock) {
        this.privacy = privacy;
        this.exports = exports;
        this.clients = clients;
        this.clock = clock;
        this.exportLimiter = new SlidingWindowLimiter(EXPORTS_PER_HOUR, Duration.ofHours(1), 10_000, clock);
    }

    @GetMapping("/api/public/legal")
    public ResponseEntity<LegalInfo> legal() {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePublic())
                .body(privacy.legalInfo());
    }

    @GetMapping("/api/privacy/me")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PrivacyStatus> myStatus() {
        return ResponseEntity.ok(privacy.myStatus());
    }

    @PostMapping("/api/privacy/me/accept")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PrivacyStatus> accept(@Valid @RequestBody AcceptRequest request) {
        return ResponseEntity.ok(privacy.accept(request));
    }

    @PostMapping("/api/privacy/me/deletion-request")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PrivacyStatus> requestDeletion(@Valid @RequestBody(required = false) DeletionRequest request) {
        return ResponseEntity.ok(privacy.requestDeletion(request == null ? null : request.reason()));
    }

    /**
     * ZIP with datos.json and the client's files (art. 15 and 20). Written straight to the response, in this
     * request (no async dispatch, which would need the session again).
     */
    @GetMapping("/api/privacy/me/export")
    @PreAuthorize("hasRole('CLIENT')")
    public void export(HttpServletResponse response) throws IOException {
        Client client = clients.getCurrentClient();
        if (!exportLimiter.tryAcquire(String.valueOf(client.getUserId()))) {
            throw new TooManyRequestsException("Ya has descargado tus datos varias veces en la última hora. Inténtalo más tarde.");
        }
        DataExportService.Export export = exports.collect(client.getId(), client.getUserId());
        String name = "mis-datos-adrifitt-" + LocalDate.now(clock) + ".zip";
        response.setContentType("application/zip");
        response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString());
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        exports.write(export, response.getOutputStream());
    }
}
