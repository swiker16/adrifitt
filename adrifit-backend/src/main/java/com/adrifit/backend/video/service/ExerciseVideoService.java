package com.adrifit.backend.video.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.common.space.SpaceContext;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.video.domain.ExerciseVideo;
import com.adrifit.backend.video.dto.ExerciseVideoDtos.DemoVideoRef;
import com.adrifit.backend.video.dto.ExerciseVideoDtos.ExerciseVideoResponse;
import com.adrifit.backend.video.dto.VideoDtos.StreamLink;
import com.adrifit.backend.video.repository.ExerciseVideoRepository;
import com.adrifit.backend.workout.repository.ClientWorkoutRepository;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

/**
 * Demonstration videos of the exercises. The trainer uploads (or records) one per exercise; routine
 * exercises with that name carry only its id and length ({@link #refsFor}), and the file is streamed
 * through a short-lived signed link when someone presses play. Clients can only open the videos of the
 * exercises of their own routine.
 */
@Service
@Transactional(readOnly = true)
public class ExerciseVideoService {

    private final ExerciseVideoRepository repository;
    private final ClientWorkoutRepository clientWorkouts;
    private final ClientService clientService;
    private final FileStorageService storage;
    private final VideoLinkSigner signer;
    private final SpaceContext space;
    private final long maxBytes;

    public ExerciseVideoService(ExerciseVideoRepository repository, ClientWorkoutRepository clientWorkouts,
                                ClientService clientService, FileStorageService storage, VideoLinkSigner signer,
                                SpaceContext space, @Value("${adrifit.videos.max-size-mb:200}") long maxSizeMb) {
        this.repository = repository;
        this.clientWorkouts = clientWorkouts;
        this.clientService = clientService;
        this.storage = storage;
        this.signer = signer;
        this.space = space;
        this.maxBytes = maxSizeMb * 1024 * 1024;
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    public List<ExerciseVideoResponse> findAll() {
        return repository.findAllByOrderByExerciseNameAsc().stream().map(ExerciseVideoService::toResponse).toList();
    }

    /**
     * Uploads the demonstration of an exercise. If it already had one, the new video replaces it (the old
     * file is deleted once saved), so every routine with that exercise shows the new one.
     */
    @Transactional
    public ExerciseVideoResponse upload(MultipartFile file, String exerciseName, Integer durationSeconds) {
        String name = exerciseName == null ? "" : exerciseName.trim().replaceAll("\\s+", " ");
        String key = ExerciseKeys.of(name);
        if (key.isEmpty()) {
            throw new BusinessException("Indica el ejercicio del vídeo");
        }
        if (name.length() > 150) {
            throw new BusinessException("El nombre del ejercicio es demasiado largo");
        }
        String contentType = VideoFiles.detectType(file, maxBytes);
        boolean sandbox = space.trainerSpace().orElse(false);
        String storageKey = "exercise-videos/" + (sandbox ? "test/" : "") + UUID.randomUUID() + VideoFiles.extension(contentType);
        try (InputStream in = file.getInputStream()) {
            storage.store(storageKey, in, file.getSize(), contentType);
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer el vídeo");
        }
        Integer duration = durationSeconds != null && durationSeconds > 0 && durationSeconds < 36_000 ? durationSeconds : null;
        ExerciseVideo video = repository.findBySandboxAndExerciseKey(sandbox, key).orElse(null);
        if (video != null) {
            deleteFileAfterCommit(video.getStorageKey());
            video.setExerciseName(name);
            video.setStorageKey(storageKey);
            video.setContentType(contentType);
            video.setFileSize(file.getSize());
            video.setDurationSeconds(duration);
        } else {
            video = ExerciseVideo.builder()
                    .exerciseKey(key)
                    .exerciseName(name)
                    .storageKey(storageKey)
                    .contentType(contentType)
                    .fileSize(file.getSize())
                    .durationSeconds(duration)
                    .sandbox(sandbox)
                    .build();
        }
        return toResponse(repository.save(video));
    }

    /** The exercise is left without video: its "Ver vídeo" button disappears from every routine. */
    @Transactional
    public void delete(Long id) {
        ExerciseVideo video = getOrThrow(id);
        repository.delete(video);
        deleteFileAfterCommit(video.getStorageKey());
    }

    // ── Routines ────────────────────────────────────────────────────────────

    /**
     * Video of each exercise name of a routine (one query), keyed by {@link ExerciseKeys}; exercises
     * without video are not in the map.
     */
    public Map<String, DemoVideoRef> refsFor(boolean sandbox, Collection<String> exerciseNames) {
        List<String> keys = exerciseNames.stream().filter(Objects::nonNull).map(ExerciseKeys::of)
                .filter(k -> !k.isEmpty()).distinct().toList();
        if (keys.isEmpty()) {
            return Map.of();
        }
        return repository.findInSpace(sandbox, keys).stream().collect(Collectors.toMap(ExerciseVideo::getExerciseKey,
                v -> new DemoVideoRef(v.getId(), v.getDurationSeconds()), (a, b) -> a));
    }

    // ── Playback ────────────────────────────────────────────────────────────

    /**
     * Signed streaming link (3 h). Trainer: any video of his space. Client: only one of an exercise of his
     * active routine (anything else looks like a missing video).
     */
    public StreamLink streamLink(Long id) {
        ExerciseVideo video = getAccessible(id);
        long exp = signer.expiry().getEpochSecond();
        String base = "/api/exercise-videos/" + video.getId() + "/stream?exp=" + exp + "&sig=" + signer.signExercise(video.getId(), exp);
        // ngsw-bypass: the Angular service worker must not proxy (or cache) video range requests.
        return new StreamLink(base + "&ngsw-bypass=true", base + "&download=true&ngsw-bypass=true", Instant.ofEpochSecond(exp));
    }

    /** Resolves a signed link; an invalid or expired signature looks like a missing video. */
    public ExerciseVideo getBySignedLink(Long id, long exp, String sig) {
        if (!signer.isValidExercise(id, exp, sig)) {
            throw new ResourceNotFoundException(NOT_FOUND);
        }
        return repository.findById(id).orElseThrow(() -> new ResourceNotFoundException(NOT_FOUND));
    }

    public Resource openContent(ExerciseVideo video) {
        return storage.loadResource(video.getStorageKey());
    }

    private static final String NOT_FOUND = "No se ha encontrado el vídeo (puede que se haya eliminado)";

    private ExerciseVideo getAccessible(Long id) {
        if (SecurityUtils.isTrainer()) {
            return getOrThrow(id);
        }
        Client client = clientService.getCurrentClient();
        ExerciseVideo video = repository.findById(id)
                .filter(v -> v.isSandbox() == client.isSandbox())
                .orElseThrow(() -> new ResourceNotFoundException(NOT_FOUND));
        boolean inRoutine = clientWorkouts.findByClientIdAndActiveTrue(client.getId())
                .map(cw -> cw.getWorkout().getExercises().stream()
                        .anyMatch(e -> ExerciseKeys.of(e.getExerciseName()).equals(video.getExerciseKey())))
                .orElse(false);
        if (!inRoutine) {
            throw new ResourceNotFoundException(NOT_FOUND);
        }
        return video;
    }

    /** Trainer requests are filtered by space: a video of the other space is not found. */
    private ExerciseVideo getOrThrow(Long id) {
        return repository.findById(id).orElseThrow(() -> new ResourceNotFoundException(NOT_FOUND));
    }

    private void deleteFileAfterCommit(String storageKey) {
        Runnable delete = () -> {
            try {
                storage.delete(storageKey);
            } catch (RuntimeException ignored) {
                // already gone
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    delete.run();
                }
            });
        } else {
            delete.run();
        }
    }

    static ExerciseVideoResponse toResponse(ExerciseVideo v) {
        return new ExerciseVideoResponse(v.getId(), v.getExerciseName(), v.getContentType(), v.getFileSize(),
                v.getDurationSeconds(), v.getCreatedAt(), v.getUpdatedAt());
    }
}
