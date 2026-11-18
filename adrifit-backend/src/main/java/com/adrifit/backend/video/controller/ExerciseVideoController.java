package com.adrifit.backend.video.controller;

import com.adrifit.backend.video.domain.ExerciseVideo;
import com.adrifit.backend.video.dto.ExerciseVideoDtos.ExerciseVideoResponse;
import com.adrifit.backend.video.dto.VideoDtos.StreamLink;
import com.adrifit.backend.video.service.ExerciseVideoService;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** Demonstration videos of the exercises (one per exercise, shown in every routine that has it). */
@RestController
public class ExerciseVideoController {

    private final ExerciseVideoService service;

    public ExerciseVideoController(ExerciseVideoService service) {
        this.service = service;
    }

    @GetMapping("/api/exercise-videos")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<ExerciseVideoResponse>> findAll() {
        return ResponseEntity.ok(service.findAll());
    }

    /** Creates the exercise's video, or replaces the one it had. */
    @PostMapping(value = "/api/exercise-videos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<ExerciseVideoResponse> upload(@RequestParam("file") MultipartFile file,
                                                        @RequestParam("exerciseName") String exerciseName,
                                                        @RequestParam(value = "durationSeconds", required = false) Integer durationSeconds) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.upload(file, exerciseName, durationSeconds));
    }

    @DeleteMapping("/api/exercise-videos/{id}")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/api/exercise-videos/{id}/link")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<StreamLink> link(@PathVariable Long id) {
        return ResponseEntity.ok(service.streamLink(id));
    }

    /**
     * Public but signed (VideoLinkSigner, its own subject). A {@link Resource} lets Spring answer HTTP range
     * requests (206), which browsers use to stream and seek.
     */
    @GetMapping("/api/exercise-videos/{id}/stream")
    public ResponseEntity<Resource> stream(@PathVariable Long id,
                                           @RequestParam("exp") long exp,
                                           @RequestParam("sig") String sig,
                                           @RequestParam(value = "download", defaultValue = "false") boolean download) {
        ExerciseVideo video = service.getBySignedLink(id, exp, sig);
        // iPhone .mov files use an MP4-compatible container: Chrome only plays them announced as video/mp4.
        String type = !download && "video/quicktime".equals(video.getContentType()) ? "video/mp4" : video.getContentType();
        ResponseEntity.BodyBuilder response = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(type))
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store");
        if (download) {
            String key = video.getStorageKey();
            String name = video.getExerciseName().replaceAll("[^\\p{L}\\p{N} _-]", "").trim().replace(' ', '-')
                    + key.substring(key.lastIndexOf('.'));
            response.header(HttpHeaders.CONTENT_DISPOSITION,
                    ContentDisposition.attachment().filename(name, StandardCharsets.UTF_8).build().toString());
        }
        return response.body(service.openContent(video));
    }
}
