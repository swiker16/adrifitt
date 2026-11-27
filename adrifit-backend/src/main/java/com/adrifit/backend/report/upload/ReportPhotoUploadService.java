package com.adrifit.backend.report.upload;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.common.storage.ImageFiles;
import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Check-in photos uploaded one by one as the client takes them (POST /api/reports/uploads), so the
 * check-in itself only carries their ids. They belong to the client who uploaded them, can be removed
 * while he is still choosing, and are deleted with their file when the check-in is never sent.
 */
@Service
@Transactional(readOnly = true)
public class ReportPhotoUploadService {

    private static final Logger log = LoggerFactory.getLogger(ReportPhotoUploadService.class);
    private static final long MAX_SIZE = 10L * 1024 * 1024;
    /** Unsent uploads are kept this long (a check-in left half done until the next day still works). */
    static final Duration KEEP = Duration.ofHours(24);
    /** Pending uploads per client: seven photos plus retakes. Beyond it the oldest go. */
    static final int MAX_PENDING = 30;

    private final ReportPhotoUploadRepository repository;
    private final FileStorageService storage;
    private final ClientService clientService;
    private final Clock clock;

    public ReportPhotoUploadService(ReportPhotoUploadRepository repository, FileStorageService storage,
                                    ClientService clientService, Clock clock) {
        this.repository = repository;
        this.storage = storage;
        this.clientService = clientService;
        this.clock = clock;
    }

    /** Stores one photo of the check-in the current client is filling in and returns its id. */
    @Transactional
    public ReportPhotoUpload upload(MultipartFile file) {
        Long clientId = clientService.getCurrentClientId();
        if (file == null || file.isEmpty()) {
            throw new BusinessException("Falta la foto");
        }
        String type = ImageFiles.detectType(file, MAX_SIZE);
        List<ReportPhotoUpload> pending = repository.findByClientIdOrderByCreatedAtAsc(clientId);
        for (int i = 0; i <= pending.size() - MAX_PENDING; i++) {
            remove(pending.get(i));
        }
        String key = "photos/" + clientId + "/" + UUID.randomUUID() + ImageFiles.extension(type);
        try (InputStream in = file.getInputStream()) {
            storage.store(key, in, file.getSize(), type);
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer la imagen");
        }
        return repository.save(ReportPhotoUpload.builder()
                .clientId(clientId)
                .storageKey(key)
                .contentType(type)
                .fileSize(file.getSize())
                .createdAt(Instant.now(clock))
                .build());
    }

    /** The client took the photo again or removed it before sending. */
    @Transactional
    public void deleteMine(Long id) {
        remove(mine(id));
    }

    /**
     * The uploads of the check-in being sent, in the order asked. An id that is not the client's or has
     * already been cleaned up (more than 24 hours old) is a 404: the app then sends that photo again.
     */
    public List<ReportPhotoUpload> takeMine(Long clientId, Collection<Long> ids) {
        if (new HashSet<>(ids).size() != ids.size()) {
            throw new BusinessException("La misma foto va dos veces en el seguimiento");
        }
        Map<Long, ReportPhotoUpload> found = repository.findAllById(ids).stream()
                .filter(u -> u.getClientId().equals(clientId))
                .collect(Collectors.toMap(ReportPhotoUpload::getId, Function.identity()));
        List<ReportPhotoUpload> out = new ArrayList<>();
        for (Long id : ids) {
            ReportPhotoUpload u = found.get(id);
            if (u == null) {
                throw new ResourceNotFoundException("Una de las fotos ya no está en el servidor: vuelve a enviarla");
            }
            out.add(u);
        }
        return out;
    }

    /** Used by the check-in: the file now belongs to a progress photo, only the row goes. */
    @Transactional
    public void consumed(List<ReportPhotoUpload> uploads) {
        repository.deleteAll(uploads);
    }

    /** Every hour: photos of check-ins never sent, with their files (GDPR: nothing kept without a reason). */
    @Scheduled(cron = "${adrifit.jobs.report-uploads-cron:0 23 * * * *}")
    @Transactional
    public void cleanUp() {
        List<ReportPhotoUpload> old = repository.findByCreatedAtBefore(Instant.now(clock).minus(KEEP));
        old.forEach(this::remove);
        if (!old.isEmpty()) {
            log.info("Deleted {} check-in photos that were uploaded but never sent", old.size());
        }
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        repository.findByClientIdOrderByCreatedAtAsc(event.clientId()).forEach(this::remove);
    }

    private ReportPhotoUpload mine(Long id) {
        Long clientId = clientService.getCurrentClientId();
        return repository.findById(id).filter(u -> u.getClientId().equals(clientId))
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la foto"));
    }

    private void remove(ReportPhotoUpload u) {
        repository.delete(u);
        try {
            storage.delete(u.getStorageKey());
        } catch (RuntimeException e) {
            log.warn("Could not delete the file of check-in upload {}", u.getId(), e);
        }
    }
}
