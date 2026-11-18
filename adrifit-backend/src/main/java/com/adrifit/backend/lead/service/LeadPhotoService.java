package com.adrifit.backend.lead.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.lead.domain.LeadPhoto;
import com.adrifit.backend.lead.dto.QuestionnaireView;
import com.adrifit.backend.lead.repository.LeadPhotoRepository;
import com.adrifit.backend.photo.domain.PhotoPose;
import com.adrifit.backend.photo.domain.ProgressPhoto;
import com.adrifit.backend.photo.repository.ProgressPhotoRepository;
import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Photos sent with the initial questionnaire. Only the trainer sees them; when the request is
 * accepted they are copied to the client's photo gallery (so the "before" photos are there).
 */
@Service
@Transactional(readOnly = true)
public class LeadPhotoService {

    public static final int MAX_PHOTOS = 6;
    private static final long MAX_SIZE = 10L * 1024 * 1024;

    private final LeadPhotoRepository repository;
    private final ProgressPhotoRepository progressPhotos;
    private final FileStorageService storage;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;

    public LeadPhotoService(LeadPhotoRepository repository, ProgressPhotoRepository progressPhotos, FileStorageService storage,
                            org.springframework.jdbc.core.JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.repository = repository;
        this.progressPhotos = progressPhotos;
        this.storage = storage;
    }

    /** A questionnaire photo and the slot it was sent in. */
    public record Upload(MultipartFile file, PhotoPose pose) {
    }

    /**
     * Pairs each file with the pose in the same position ({@code poses}: FRONT, SIDE, BACK or OTHER; a
     * photo without one is OTHER), drops the empty parts and checks everything before anything is
     * saved (so a bad photo does not leave half an answer).
     */
    public List<Upload> validate(List<MultipartFile> files, List<String> poses) {
        List<MultipartFile> given = files == null ? List.of() : files;
        List<String> names = poses == null ? List.of() : poses;
        if (names.size() > given.size()) {
            throw new BusinessException("Hay más poses que fotos: indica una pose por foto");
        }
        List<Upload> uploads = new ArrayList<>();
        for (int i = 0; i < given.size(); i++) {
            MultipartFile file = given.get(i);
            if (file != null && !file.isEmpty()) {
                uploads.add(new Upload(file, parsePose(i < names.size() ? names.get(i) : null)));
            }
        }
        if (uploads.size() > MAX_PHOTOS) {
            throw new BusinessException("Puedes enviar como máximo " + MAX_PHOTOS + " fotos");
        }
        uploads.forEach(u -> imageType(u.file()));
        return uploads;
    }

    @Transactional
    public void store(Long leadId, List<Upload> uploads) {
        for (Upload upload : uploads) {
            MultipartFile file = upload.file();
            String type = imageType(file);
            String key = "leads/" + leadId + "/" + UUID.randomUUID() + extension(type);
            try (InputStream in = file.getInputStream()) {
                storage.store(key, in, file.getSize(), type);
            } catch (IOException e) {
                throw new BusinessException("No se pudo guardar una de las fotos");
            }
            repository.save(LeadPhoto.builder().leadId(leadId).storageKey(key).contentType(type).fileSize(file.getSize())
                    .pose(upload.pose()).build());
        }
    }

    public List<QuestionnaireView.Photo> list(Long leadId) {
        return repository.findByLeadIdOrderByIdAsc(leadId).stream()
                .map(p -> new QuestionnaireView.Photo(p.getId(), "/api/leads/" + leadId + "/photos/" + p.getId() + "/content",
                        p.getPose()))
                .toList();
    }

    public record Content(Resource resource, String contentType, long size) {
    }

    public Content open(Long leadId, Long photoId) {
        LeadPhoto photo = repository.findById(photoId).filter(p -> p.getLeadId().equals(leadId))
                .orElseThrow(() -> new ResourceNotFoundException("Foto no encontrada"));
        return new Content(storage.loadResource(photo.getStorageKey()), photo.getContentType(), photo.getFileSize());
    }

    /** Copies the questionnaire photos into the new client's gallery. */
    @Transactional
    public void copyToClient(Long leadId, Long clientId, LocalDate takenOn) {
        for (LeadPhoto photo : repository.findByLeadIdOrderByIdAsc(leadId)) {
            String key = "photos/" + clientId + "/" + UUID.randomUUID() + extension(photo.getContentType());
            try (InputStream in = storage.load(photo.getStorageKey())) {
                storage.store(key, in, photo.getFileSize(), photo.getContentType());
            } catch (IOException | RuntimeException e) {
                continue;
            }
            progressPhotos.save(ProgressPhoto.builder()
                    .clientId(clientId)
                    .takenOn(takenOn)
                    // Its slot, so it can be compared with the check-in photos of the same pose.
                    .pose(photo.getPose() != null ? photo.getPose() : PhotoPose.OTHER)
                    .notes("Cuestionario inicial")
                    .storageKey(key)
                    .contentType(photo.getContentType())
                    .fileSize(photo.getFileSize())
                    .build());
        }
    }

    /** GDPR: the request is deleted, its photos too (the files once the deletion is committed). */
    @Transactional
    public void deleteAll(Long leadId) {
        List<LeadPhoto> photos = repository.findByLeadIdOrderByIdAsc(leadId);
        repository.deleteAll(photos);
        deleteFilesAfterCommit(photos.stream().map(LeadPhoto::getStorageKey).toList());
    }

    /**
     * GDPR: deletes whole requests (rows, photos and files) by id with plain SQL, whatever space they are in (the
     * Hibernate space filter must not hide a request that has to go).
     */
    @Transactional
    public void deleteLeads(List<Long> leadIds) {
        for (Long id : leadIds) {
            List<String> keys = jdbc.queryForList("SELECT storage_key FROM lead_photos WHERE lead_id = ?", String.class, id);
            jdbc.update("DELETE FROM lead_photos WHERE lead_id = ?", id);
            jdbc.update("DELETE FROM leads WHERE id = ?", id);
            deleteFilesAfterCommit(keys);
        }
    }

    /** Files go only if the database change is kept (a rollback must not leave rows without their files). */
    private void deleteFilesAfterCommit(List<String> keys) {
        if (keys.isEmpty()) {
            return;
        }
        Runnable delete = () -> keys.forEach(k -> {
            try {
                storage.delete(k);
            } catch (RuntimeException ignored) {
                // file already gone
            }
        });
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
            org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                    new org.springframework.transaction.support.TransactionSynchronization() {
                        @Override
                        public void afterCommit() {
                            delete.run();
                        }
                    });
        } else {
            delete.run();
        }
    }

    private static PhotoPose parsePose(String name) {
        if (name == null || name.isBlank()) {
            return PhotoPose.OTHER;
        }
        try {
            return PhotoPose.valueOf(name.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new BusinessException("La pose «" + name.trim() + "» no es válida (FRONT, SIDE, BACK u OTHER)");
        }
    }

    /** Trusts the file signature (JPEG / PNG / WEBP), not the declared type. */
    private static String imageType(MultipartFile file) {
        if (file.getSize() > MAX_SIZE) {
            throw new BusinessException("Cada foto puede ocupar como máximo 10 MB");
        }
        byte[] h = new byte[12];
        try (InputStream in = file.getInputStream()) {
            if (in.readNBytes(h, 0, 12) < 12) {
                throw new BusinessException("Una de las fotos no es una imagen válida");
            }
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer una de las fotos");
        }
        if ((h[0] & 0xFF) == 0xFF && (h[1] & 0xFF) == 0xD8 && (h[2] & 0xFF) == 0xFF) return "image/jpeg";
        if ((h[0] & 0xFF) == 0x89 && h[1] == 'P' && h[2] == 'N' && h[3] == 'G') return "image/png";
        if (h[0] == 'R' && h[1] == 'I' && h[2] == 'F' && h[3] == 'F' && h[8] == 'W' && h[9] == 'E' && h[10] == 'B' && h[11] == 'P') {
            return "image/webp";
        }
        throw new BusinessException("Las fotos deben ser JPG, PNG o WEBP");
    }

    private static String extension(String type) {
        return switch (type) {
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            default -> ".jpg";
        };
    }
}
