package com.adrifit.backend.clientimport;

import com.adrifit.backend.clientimport.ImportDtos.Invites;
import com.adrifit.backend.clientimport.ImportDtos.Preview;
import com.adrifit.backend.clientimport.ImportDtos.Result;
import com.adrifit.backend.clientimport.ImportDtos.SendRequest;
import com.adrifit.backend.clientimport.ImportDtos.SendResult;
import jakarta.validation.Valid;
import java.util.Map;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Clientes › Importar: template, preview, import, and the activation emails of the imported clients. */
@RestController
@RequestMapping("/api/trainer/import")
@PreAuthorize("hasRole('TRAINER')")
public class ClientImportController {

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final ClientImportService service;
    private final ImportInviteService invites;

    public ClientImportController(ClientImportService service, ImportInviteService invites) {
        this.service = service;
        this.invites = invites;
    }

    @GetMapping("/template")
    public ResponseEntity<byte[]> template() {
        return ResponseEntity.ok()
                .contentType(XLSX)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename("plantilla-importacion-adrifitt.xlsx").build().toString())
                .body(service.template());
    }

    /** What the file would import and its problems, row by row. Saves nothing. */
    @PostMapping(value = "/preview", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Preview> preview(@RequestParam("file") MultipartFile file) {
        return ResponseEntity.ok(service.preview(file));
    }

    /** Imports the file (all or nothing). No email goes out: see /invites/send. */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<Result> importFile(@RequestParam("file") MultipartFile file) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.importFile(file));
    }

    @GetMapping("/invites")
    public ResponseEntity<Invites> invites() {
        return ResponseEntity.ok(invites.list());
    }

    /** Imported clients still waiting for their activation email (the «Enviar» notice). */
    @GetMapping("/invites/pending-count")
    public ResponseEntity<Map<String, Long>> pendingCount() {
        return ResponseEntity.ok(Map.of("pending", invites.pendingCount()));
    }

    @PostMapping("/invites/send")
    public ResponseEntity<SendResult> send(@Valid @RequestBody SendRequest request) {
        return ResponseEntity.ok(invites.send(request));
    }
}
