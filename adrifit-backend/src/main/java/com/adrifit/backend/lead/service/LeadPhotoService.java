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
import java.util.List;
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

    public LeadPhotoService(LeadPhotoRepository repository, ProgressPhotoRepository progressPhotos, FileStorageService storage) {
        this.repository = repository;
        this.progressPhotos = progressPhotos;
        this.storage = storage;
    }

    /** Checks the files before anything is saved (so a bad photo does not leave half an answer). */
    public void validate(List<MultipartFile> files) {
        List<MultipartFile> photos = nonEmpty(files);
        if (photos.size() > MAX_PHOTOS) {
            throw new BusinessException("Puedes enviar como máximo " + MAX_PHOTOS + " fotos");
        }
        photos.forEach(LeadPhotoService::imageType);
    }

    @Transactional
    public void store(Long leadId, List<MultipartFile> files) {
        for (MultipartFile file : nonEmpty(files)) {
            String type = imageType(file);
            String key = "leads/" + leadId + "/" + UUID.randomUUID() + extension(type);
            try (InputStream in = file.getInputStream()) {
                storage.store(key, in, file.getSize(), type);
            } catch (IOException e) {
                throw new BusinessException("No se pudo guardar una de las fotos");
            }
            repository.save(LeadPhoto.builder().leadId(leadId).storageKey(key).contentType(type).fileSize(file.getSize()).build());
        }
    }

    public List<QuestionnaireView.Photo> list(Long leadId) {
        return repository.findByLeadIdOrderByIdAsc(leadId).stream()
                .map(p -> new QuestionnaireView.Photo(p.getId(), "/api/leads/" + leadId + "/photos/" + p.getId() + "/content"))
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
                    .pose(PhotoPose.OTHER)
                    .notes("Cuestionario inicial")
                    .storageKey(key)
                    .contentType(photo.getContentType())
                    .fileSize(photo.getFileSize())
                    .build());
        }
    }

    /** GDPR: the request is deleted, its photos too. */
    @Transactional
    public void deleteAll(Long leadId) {
        List<LeadPhoto> photos = repository.findByLeadIdOrderByIdAsc(leadId);
        repository.deleteAll(photos);
        photos.forEach(p -> {
            try {
                storage.delete(p.getStorageKey());
            } catch (RuntimeException ignored) {
                // file already gone
            }
        });
    }

    private static List<MultipartFile> nonEmpty(List<MultipartFile> files) {
        return files == null ? List.of() : files.stream().filter(f -> f != null && !f.isEmpty()).toList();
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
