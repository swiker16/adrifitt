package com.adrifit.backend.photo.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.common.space.SpaceGuard;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.common.storage.ImageFiles;
import com.adrifit.backend.photo.domain.PhotoPose;
import com.adrifit.backend.photo.domain.ProgressPhoto;
import com.adrifit.backend.photo.dto.PhotoDtos.PhotoResponse;
import com.adrifit.backend.photo.repository.ProgressPhotoRepository;
import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional(readOnly = true)
public class ProgressPhotoService {

    private static final long MAX_SIZE = 10L * 1024 * 1024;

    private final ProgressPhotoRepository repository;
    private final FileStorageService storage;
    private final ClientService clientService;
    private final SpaceGuard spaceGuard;
    private final Clock clock;

    public ProgressPhotoService(ProgressPhotoRepository repository,
                                FileStorageService storage,
                                ClientService clientService,
                                SpaceGuard spaceGuard,
                                Clock clock) {
        this.clock = clock;
        this.spaceGuard = spaceGuard;
        this.repository = repository;
        this.storage = storage;
        this.clientService = clientService;
    }

    @Transactional
    public PhotoResponse uploadMine(MultipartFile file, LocalDate takenOn, PhotoPose pose, String notes) {
        Client client = clientService.getCurrentClient();
        if (takenOn == null) {
            takenOn = LocalDate.now(clock);
        }
        if (takenOn.isAfter(LocalDate.now(clock))) {
            throw new BusinessException("La fecha de la foto no puede ser futura");
        }
        if (notes != null && notes.length() > 500) {
            throw new BusinessException("Las notas no pueden superar los 500 caracteres");
        }
        return toResponse(store(client.getId(), null, file, detectImageType(file), takenOn, pose, notes));
    }

    /**
     * Photos sent together with a check-in report, each with the pose in the same position of
     * {@code poses} (OTHER when there is none). Every file is validated before anything is stored, so
     * an invalid photo rejects the whole report.
     */
    @Transactional
    public List<PhotoResponse> storeForReport(Long clientId, Long reportId, List<MultipartFile> files,
                                              List<PhotoPose> poses, LocalDate takenOn) {
        List<String> types = files.stream().map(this::detectImageType).toList();
        List<PhotoResponse> stored = new java.util.ArrayList<>();
        for (int i = 0; i < files.size(); i++) {
            PhotoPose pose = i < poses.size() && poses.get(i) != null ? poses.get(i) : PhotoPose.OTHER;
            stored.add(toResponse(store(clientId, reportId, files.get(i), types.get(i), takenOn, pose, null)));
        }
        return stored;
    }

    /**
     * A check-in photo that was already uploaded in the background: the progress photo points to the same
     * file (nothing is copied or uploaded again).
     */
    @Transactional
    public PhotoResponse attachUploaded(Long clientId, Long reportId, String storageKey, String contentType, long size,
                                        LocalDate takenOn, PhotoPose pose) {
        return toResponse(repository.save(ProgressPhoto.builder()
                .clientId(clientId)
                .reportId(reportId)
                .takenOn(takenOn)
                .pose(pose != null ? pose : PhotoPose.OTHER)
                .storageKey(storageKey)
                .contentType(contentType)
                .fileSize(size)
                .build()));
    }

    /** Photos of several reports at once, grouped by report id. */
    public java.util.Map<Long, List<PhotoResponse>> findForReports(java.util.Collection<Long> reportIds) {
        if (reportIds.isEmpty()) {
            return java.util.Map.of();
        }
        return repository.findByReportIdInOrderByIdAsc(reportIds).stream()
                .collect(java.util.stream.Collectors.groupingBy(ProgressPhoto::getReportId,
                        java.util.stream.Collectors.mapping(this::toResponse, java.util.stream.Collectors.toList())));
    }

    private ProgressPhoto store(Long clientId, Long reportId, MultipartFile file, String contentType,
                                LocalDate takenOn, PhotoPose pose, String notes) {

        String key = "photos/" + clientId + "/" + UUID.randomUUID() + ImageFiles.extension(contentType);
        try (InputStream in = file.getInputStream()) {
            storage.store(key, in, file.getSize(), contentType);
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer la imagen");
        }

        return repository.save(ProgressPhoto.builder()
                .clientId(clientId)
                .reportId(reportId)
                .takenOn(takenOn)
                .pose(pose != null ? pose : PhotoPose.FRONT)
                .notes(notes)
                .storageKey(key)
                .contentType(contentType)
                .fileSize(file.getSize())
                .build());
    }

    public List<PhotoResponse> findMine() {
        return findForClient(clientService.getCurrentClientId());
    }

    public List<PhotoResponse> findForClient(Long clientId) {
        clientService.assertCanAccess(clientId);
        return repository.findByClientIdOrderByTakenOnDescIdDesc(clientId).stream().map(this::toResponse).toList();
    }

    /** Returns the photo if the current user may see it (its owner or the trainer). */
    public ProgressPhoto getAccessible(Long id) {
        ProgressPhoto photo = getOrThrow(id);
        if (!SecurityUtils.isTrainer() && !photo.getClientId().equals(clientService.getCurrentClientId())) {
            throw new ResourceNotFoundException("No se ha encontrado la foto (puede que se haya eliminado)");
        }
        return photo;
    }

    public InputStream openContent(ProgressPhoto photo) {
        return storage.load(photo.getStorageKey());
    }

    @Transactional
    public void deleteMine(Long id) {
        ProgressPhoto photo = getOrThrow(id);
        if (!photo.getClientId().equals(clientService.getCurrentClientId())) {
            throw new ResourceNotFoundException("No se ha encontrado la foto (puede que se haya eliminado)");
        }
        repository.delete(photo);
        storage.delete(photo.getStorageKey());
    }

    @Transactional
    public PhotoResponse comment(Long id, String comment) {
        ProgressPhoto photo = getOrThrow(id);
        photo.setTrainerComment(comment == null || comment.isBlank() ? null : comment.trim());
        return toResponse(repository.save(photo));
    }

    public long countForClient(Long clientId) {
        return repository.countByClientId(clientId);
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        List<ProgressPhoto> photos = repository.findByClientIdOrderByTakenOnDescIdDesc(event.clientId());
        repository.deleteAll(photos);
        photos.forEach(p -> storage.delete(p.getStorageKey()));
    }

    private String detectImageType(MultipartFile file) {
        return ImageFiles.detectType(file, MAX_SIZE);
    }

    private ProgressPhoto getOrThrow(Long id) {
        String notFound = "No se ha encontrado la foto (puede que se haya eliminado)";
        ProgressPhoto photo = repository.findById(id).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireClientSpace(photo.getClientId(), notFound);
        return photo;
    }

    private PhotoResponse toResponse(ProgressPhoto p) {
        return new PhotoResponse(p.getId(), p.getClientId(), p.getReportId(), p.getTakenOn(), p.getPose(), p.getNotes(),
                p.getTrainerComment(), p.getContentType(), p.getFileSize(), p.getUploadedAt(),
                "/api/photos/" + p.getId() + "/content");
    }
}
