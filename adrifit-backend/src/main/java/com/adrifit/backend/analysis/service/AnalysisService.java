package com.adrifit.backend.analysis.service;

import com.adrifit.backend.analysis.domain.AnalysisStatus;
import com.adrifit.backend.analysis.domain.ClientAnalysis;
import com.adrifit.backend.analysis.dto.AnalysisNoteRequest;
import com.adrifit.backend.analysis.dto.AnalysisResponse;
import com.adrifit.backend.analysis.dto.ReviewAnalysisRequest;
import com.adrifit.backend.analysis.dto.UploadAnalysisRequest;
import com.adrifit.backend.analysis.mapper.AnalysisMapper;
import com.adrifit.backend.analysis.repository.ClientAnalysisRepository;
import com.adrifit.backend.analysis.repository.ClientLabel;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.common.space.SpaceGuard;
import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.user.service.UserService;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

@Service
@Transactional(readOnly = true)
public class AnalysisService {

    private static final Logger log = LoggerFactory.getLogger(AnalysisService.class);
    private static final long MAX_FILE_SIZE = 15L * 1024 * 1024;
    private static final byte[] PDF_MAGIC = new byte[]{0x25, 0x50, 0x44, 0x46}; // %PDF
    private static final String TOO_BIG_PHOTOS =
            "Las fotos suman más de 15 MB. Quita alguna o envíalas en dos analíticas.";

    private final ClientAnalysisRepository repository;
    private final FileStorageService storage;
    private final AnalysisMapper mapper;
    private final ClientService clientService;
    private final UserService userService;
    private final SpaceGuard spaceGuard;
    private final AnalysisPhotosPdf photosPdf;
    private final Clock clock;

    public AnalysisService(ClientAnalysisRepository repository,
                           FileStorageService storage,
                           AnalysisMapper mapper,
                           ClientService clientService,
                           UserService userService,
                           SpaceGuard spaceGuard,
                           AnalysisPhotosPdf photosPdf,
                           Clock clock) {
        this.clock = clock;
        this.photosPdf = photosPdf;
        this.spaceGuard = spaceGuard;
        this.repository = repository;
        this.storage = storage;
        this.mapper = mapper;
        this.clientService = clientService;
        this.userService = userService;
    }

    @Transactional
    public AnalysisResponse uploadForCurrentClient(UploadAnalysisRequest request, MultipartFile file) {
        Long clientId = getCurrentClientId();
        validateFile(file);
        return store(clientId, request, sanitizeFileName(file.getOriginalFilename()), file.getSize(), null,
                file::getInputStream);
    }

    /** Where the bytes of the PDF come from (the uploaded file or the PDF made from the photos). */
    private interface Content {
        InputStream open() throws IOException;
    }

    private AnalysisResponse store(Long clientId, UploadAnalysisRequest request, String originalName, long size,
                                   Integer photoCount, Content content) {
        String storedName = UUID.randomUUID() + ".pdf";

        ClientAnalysis analysis = ClientAnalysis.builder()
                .clientId(clientId)
                .title(request.title())
                .analysisDate(request.analysisDate())
                .clientComment(request.clientComment())
                .originalFileName(originalName)
                .storedFileName(storedName)
                .storageKey("analyses/" + clientId + "/tmp/" + storedName)
                .contentType("application/pdf")
                .fileSize(size)
                .photoCount(photoCount)
                .storageProvider(storage.providerName())
                .uploadedAt(Instant.now(clock))
                .status(AnalysisStatus.UPLOADED)
                .active(true)
                .build();

        analysis = repository.save(analysis);

        String finalKey = "analyses/" + clientId + "/" + analysis.getId() + "/" + storedName;
        analysis.setStorageKey(finalKey);

        try (InputStream stream = content.open()) {
            storage.store(finalKey, stream, size, "application/pdf");
        } catch (IOException | RuntimeException e) {
            repository.delete(analysis);
            log.error("Failed to store analysis file for clientId={}", clientId, e);
            throw new BusinessException("No se pudo guardar la analítica. Inténtalo de nuevo.");
        }

        analysis = repository.save(analysis);
        return mapper.toClientResponse(analysis, clientContentBaseUrl(analysis.getId()));
    }

    /**
     * Photos of a blood test on paper: checked (JPEG or PNG, at most {@link AnalysisPhotosPdf#MAX_PHOTOS},
     * 15 MB in all, like a PDF) and joined into one PDF in the order they were sent, which is stored like
     * an uploaded PDF. The trainer sees and downloads the same PDF.
     */
    @Transactional
    public AnalysisResponse uploadPhotosForCurrentClient(UploadAnalysisRequest request, List<MultipartFile> photos) {
        Long clientId = getCurrentClientId();
        if (photos.size() > AnalysisPhotosPdf.MAX_PHOTOS) {
            throw new BusinessException("Puedes enviar como máximo " + AnalysisPhotosPdf.MAX_PHOTOS + " fotos por analítica.");
        }
        long total = photos.stream().mapToLong(MultipartFile::getSize).sum();
        if (total > MAX_FILE_SIZE) {
            throw new BusinessException(TOO_BIG_PHOTOS);
        }
        List<byte[]> images = new ArrayList<>(photos.size());
        for (int i = 0; i < photos.size(); i++) {
            byte[] bytes;
            try {
                bytes = photos.get(i).getBytes();
            } catch (IOException e) {
                throw new BusinessException("No se pudo leer la foto " + (i + 1) + ".");
            }
            AnalysisPhotosPdf.check(bytes, i + 1);
            images.add(bytes);
        }
        byte[] pdf = photosPdf.build(images);
        if (pdf.length > MAX_FILE_SIZE) {
            throw new BusinessException(TOO_BIG_PHOTOS);
        }
        String name = sanitizeFileName(request.title()).replaceAll("(?i)\\.pdf$", "") + ".pdf";
        return store(clientId, request, name, pdf.length, images.size(), () -> new ByteArrayInputStream(pdf));
    }

    public List<AnalysisResponse> getMyAnalyses() {
        Long clientId = getCurrentClientId();
        return repository.findByClientIdAndActiveTrueOrderByUploadedAtDesc(clientId)
                .stream().map(a -> mapper.toClientResponse(a, clientContentBaseUrl(a.getId()))).toList();
    }

    public AnalysisResponse getMyAnalysis(Long analysisId) {
        Long clientId = getCurrentClientId();
        ClientAnalysis a = repository.findByIdAndClientIdAndActiveTrue(analysisId, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la analítica (puede que se haya eliminado)"));
        return mapper.toClientResponse(a, clientContentBaseUrl(a.getId()));
    }

    public InputStream getContentForClient(Long analysisId) {
        Long clientId = getCurrentClientId();
        ClientAnalysis a = repository.findByIdAndClientIdAndActiveTrue(analysisId, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la analítica (puede que se haya eliminado)"));
        return storage.load(a.getStorageKey());
    }

    @Transactional
    public void deleteMyAnalysis(Long analysisId) {
        Long clientId = getCurrentClientId();
        ClientAnalysis a = repository.findByIdAndClientIdAndActiveTrue(analysisId, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado la analítica (puede que se haya eliminado)"));
        if (a.getStatus() == AnalysisStatus.REVIEWED) {
            throw new BusinessException("No se puede eliminar una analítica ya revisada.");
        }
        String key = a.getStorageKey();
        a.setActive(false);
        repository.save(a);
        storage.delete(key);
    }

    public List<AnalysisResponse> getAnalysesForClient(Long clientId) {
        assertTrainerAccessToClient(clientId);
        return toTrainerResponses(repository.findByClientIdAndActiveTrueOrderByUploadedAtDesc(clientId));
    }

    public AnalysisResponse getAnalysisForTrainer(Long analysisId) {
        ClientAnalysis a = getActiveOrThrow(analysisId);
        assertTrainerAccessToClient(a.getClientId());
        return toTrainerResponse(a);
    }

    public InputStream getContentForTrainer(Long analysisId) {
        ClientAnalysis a = getActiveOrThrow(analysisId);
        assertTrainerAccessToClient(a.getClientId());
        return storage.load(a.getStorageKey());
    }

    @Transactional
    public AnalysisResponse review(Long analysisId, ReviewAnalysisRequest request) {
        ClientAnalysis a = getActiveOrThrow(analysisId);
        assertTrainerAccessToClient(a.getClientId());
        a.setStatus(AnalysisStatus.REVIEWED);
        a.setReviewedAt(Instant.now(clock));
        a.setReviewedByUserId(userService.getCurrentUser().getId());
        if (request.trainerInternalNote() != null) {
            a.setTrainerInternalNote(request.trainerInternalNote());
        }
        if (request.trainerComment() != null) {
            String comment = request.trainerComment().strip();
            a.setTrainerComment(comment.isEmpty() ? null : comment);
        }
        return toTrainerResponse(repository.save(a));
    }

    /**
     * Saves the trainer's internal note on its own: the analysis stays pending (or reviewed, with its
     * review date) as it was. An empty note removes it.
     */
    @Transactional
    public AnalysisResponse saveNote(Long analysisId, AnalysisNoteRequest request) {
        ClientAnalysis a = getActiveOrThrow(analysisId);
        assertTrainerAccessToClient(a.getClientId());
        String note = request == null || request.trainerInternalNote() == null ? null : request.trainerInternalNote().strip();
        a.setTrainerInternalNote(note == null || note.isEmpty() ? null : note);
        return toTrainerResponse(repository.save(a));
    }

    /** Trainer: every analysis of every client (optionally only the ones pending review). */
    public List<AnalysisResponse> findAllForTrainer(AnalysisStatus status) {
        List<ClientAnalysis> list = status != null
                ? repository.findByStatusAndActiveTrueOrderByUploadedAtDesc(status)
                : repository.findByActiveTrueOrderByUploadedAtDesc();
        return toTrainerResponses(list);
    }

    /** Trainer responses with the client's name and active plan, looked up for all of them in one query. */
    private List<AnalysisResponse> toTrainerResponses(List<ClientAnalysis> list) {
        Map<Long, ClientLabel> labels = clientLabels(list.stream().map(ClientAnalysis::getClientId).distinct().toList());
        return list.stream().map(a -> toTrainerResponse(a, labels.get(a.getClientId()))).toList();
    }

    private AnalysisResponse toTrainerResponse(ClientAnalysis a) {
        return toTrainerResponse(a, clientLabels(List.of(a.getClientId())).get(a.getClientId()));
    }

    private AnalysisResponse toTrainerResponse(ClientAnalysis a, ClientLabel label) {
        String name = label == null ? null : (label.getFirstName() + " " + label.getLastName()).strip();
        return mapper.toTrainerResponse(a, trainerContentBaseUrl(a.getId()), name, label == null ? null : label.getPlanName());
    }

    private Map<Long, ClientLabel> clientLabels(List<Long> clientIds) {
        if (clientIds.isEmpty()) return Map.of();
        // A client has a single active subscription; should there ever be two, the first one wins.
        return repository.findClientLabels(clientIds).stream()
                .collect(Collectors.toMap(ClientLabel::getClientId, Function.identity(), (first, second) -> first));
    }

    @org.springframework.context.event.EventListener
    @Transactional
    public void onClientDeleted(com.adrifit.backend.common.event.ClientDeletedEvent event) {
        List<ClientAnalysis> list = repository.findByClientId(event.clientId());
        repository.deleteAll(list);
        list.forEach(a -> storage.delete(a.getStorageKey()));
    }

    public long countPendingAnalyses() {
        return repository.countByStatusAndActiveTrue(AnalysisStatus.UPLOADED);
    }

    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("El archivo no puede estar vacío.");
        }
        if (file.getSize() > MAX_FILE_SIZE) {
            throw new BusinessException("El archivo supera el tamaño máximo de 15 MB.");
        }
        String ct = file.getContentType();
        if (ct == null || !ct.equals("application/pdf")) {
            throw new BusinessException("Solo se permiten archivos PDF.");
        }
        String originalName = file.getOriginalFilename();
        if (originalName != null && !originalName.toLowerCase().endsWith(".pdf")) {
            throw new BusinessException("La extensión del archivo debe ser .pdf");
        }
        try {
            byte[] header = file.getBytes();
            if (header.length < 4 || !Arrays.equals(Arrays.copyOf(header, 4), PDF_MAGIC)) {
                throw new BusinessException("El archivo no es un PDF válido.");
            }
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer el archivo.");
        }
    }

    private String sanitizeFileName(String name) {
        if (name == null) return "documento.pdf";
        String sanitized = name.replaceAll("[^a-zA-Z0-9._\\-]", "_");
        return sanitized.length() > 200 ? sanitized.substring(0, 200) : sanitized;
    }

    private ClientAnalysis getActiveOrThrow(Long id) {
        String notFound = "No se ha encontrado la analítica (puede que se haya eliminado)";
        ClientAnalysis analysis = repository.findById(id)
                .filter(ClientAnalysis::getActive)
                .orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireClientSpace(analysis.getClientId(), notFound);
        return analysis;
    }

    private void assertTrainerAccessToClient(Long clientId) {
        if (!SecurityUtils.isTrainer()) {
            throw new AccessDeniedException("Access denied");
        }
        clientService.getEntityById(clientId);
    }

    private Long getCurrentClientId() {
        return clientService.getByUserId(userService.getCurrentUser().getId()).getId();
    }

    private String clientContentBaseUrl(Long analysisId) {
        return "/api/client/analyses/" + analysisId;
    }

    private String trainerContentBaseUrl(Long analysisId) {
        return "/api/analyses/" + analysisId;
    }
}
