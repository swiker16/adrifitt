package com.adrifit.backend.report.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.report.domain.ReportStatus;
import com.adrifit.backend.report.domain.WeeklyReport;
import com.adrifit.backend.report.dto.CoachFeedbackRequest;
import com.adrifit.backend.report.dto.CreateWeeklyReportRequest;
import com.adrifit.backend.report.dto.UpdateWeeklyReportRequest;
import com.adrifit.backend.report.dto.WeeklyReportResponse;
import com.adrifit.backend.photo.domain.PhotoPose;
import com.adrifit.backend.photo.dto.PhotoDtos.PhotoResponse;
import com.adrifit.backend.photo.service.ProgressPhotoService;
import com.adrifit.backend.report.event.ReportReviewedEvent;
import com.adrifit.backend.report.mapper.WeeklyReportMapper;
import com.adrifit.backend.report.repository.WeeklyReportRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class WeeklyReportService {

    private final WeeklyReportRepository reportRepository;
    private final WeeklyReportMapper reportMapper;
    private final ClientService clientService;
    private final EmailService emailService;
    private final EmailTemplates emailTemplates;
    private final ApplicationEventPublisher events;
    private final ProgressPhotoService photoService;
    private final com.adrifit.backend.subscription.repository.SubscriptionRepository subscriptions;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final Clock clock;

    public static final int MIN_PHOTOS = 4;
    /** Frontal, perfil derecho, perfil izquierdo, espalda and libre, plus two extra. */
    public static final int MAX_PHOTOS = 7;

    public WeeklyReportService(WeeklyReportRepository reportRepository,
                               WeeklyReportMapper reportMapper,
                               ClientService clientService,
                               EmailService emailService,
                               EmailTemplates emailTemplates,
                               ApplicationEventPublisher events,
                               ProgressPhotoService photoService,
                               com.adrifit.backend.subscription.repository.SubscriptionRepository subscriptions,
                               com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                               Clock clock) {
        this.clock = clock;
        this.spaceGuard = spaceGuard;
        this.photoService = photoService;
        this.subscriptions = subscriptions;
        this.reportRepository = reportRepository;
        this.reportMapper = reportMapper;
        this.clientService = clientService;
        this.emailService = emailService;
        this.emailTemplates = emailTemplates;
        this.events = events;
    }

    @Transactional
    public WeeklyReportResponse create(Long clientId, CreateWeeklyReportRequest request) {
        Client client = clientService.assertCanAccess(clientId);
        WeeklyReport report = reportRepository.save(WeeklyReport.builder()
                .client(client)
                .weight(request.weight())
                .waist(request.waist())
                .bodyFat(request.bodyFat())
                .energyLevel(request.energyLevel())
                .dietAdherence(request.dietAdherence())
                .trainingAdherence(request.trainingAdherence())
                .comments(request.comments())
                .build());
        return reportMapper.toResponse(report);
    }

    /**
     * Client check-in: 4-6 photos with their pose (parallel list, missing = OTHER), the weight, an
     * optional comment and, also optional, energy (1-10) and diet / training adherence (0-100 %).
     */
    @Transactional
    public WeeklyReportResponse submitForCurrentClient(com.adrifit.backend.report.dto.SubmitReportRequest request,
                                                       List<org.springframework.web.multipart.MultipartFile> files,
                                                       List<String> poses,
                                                       java.util.Map<String, java.math.BigDecimal> measurements) {
        Client client = clientService.getCurrentClient();
        java.util.Map<String, java.math.BigDecimal> measures = checkMeasurements(client, measurements);
        java.math.BigDecimal weight = request.weight();
        if (weight == null || weight.compareTo(java.math.BigDecimal.valueOf(20)) < 0
                || weight.compareTo(java.math.BigDecimal.valueOf(400)) > 0) {
            throw new BusinessException("Indica un peso válido (entre 20 y 400 kg)");
        }
        String comment = request.comments() == null || request.comments().isBlank() ? null : request.comments().trim();
        if (comment != null && comment.length() > 1000) {
            throw new BusinessException("El comentario no puede superar los 1000 caracteres");
        }
        // Same limits (and messages) as the trainer's form.
        checkRange(request.energyLevel(), 1, 10, "El nivel de energía debe estar entre 1 y 10");
        checkRange(request.dietAdherence(), 0, 100, "La adherencia a la dieta debe estar entre 0 y 100");
        checkRange(request.trainingAdherence(), 0, 100, "La adherencia al entrenamiento debe estar entre 0 y 100");

        // Each pose goes with the file in the same position, so they are paired before empty parts are dropped.
        List<org.springframework.web.multipart.MultipartFile> given = files == null ? List.of() : files;
        List<String> poseNames = poses == null ? List.of() : poses;
        if (poseNames.size() > given.size()) {
            throw new BusinessException("Hay más poses que fotos: indica una pose por foto");
        }
        List<org.springframework.web.multipart.MultipartFile> photos = new java.util.ArrayList<>();
        List<PhotoPose> photoPoses = new java.util.ArrayList<>();
        for (int i = 0; i < given.size(); i++) {
            org.springframework.web.multipart.MultipartFile file = given.get(i);
            if (file != null && !file.isEmpty()) {
                photos.add(file);
                photoPoses.add(parsePose(i < poseNames.size() ? poseNames.get(i) : null));
            }
        }
        if (photos.size() < MIN_PHOTOS || photos.size() > MAX_PHOTOS) {
            throw new BusinessException("El seguimiento necesita entre " + MIN_PHOTOS + " y " + MAX_PHOTOS
                    + " fotos (has enviado " + photos.size() + ")");
        }
        WeeklyReport report = reportRepository.save(WeeklyReport.builder()
                .client(client)
                .weight(weight)
                .energyLevel(request.energyLevel())
                .dietAdherence(request.dietAdherence())
                .trainingAdherence(request.trainingAdherence())
                .comments(comment)
                .measurementsJson(reportMapper.writeMeasurements(measures))
                .build());
        List<PhotoResponse> stored = photoService.storeForReport(client.getId(), report.getId(), photos, photoPoses,
                java.time.LocalDate.now(clock));
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ReportSubmitted(
                client.getId(), report.getId()));
        return reportMapper.toResponse(report, stored);
    }

    private static void checkRange(Integer value, int min, int max, String message) {
        if (value != null && (value < min || value > max)) {
            throw new BusinessException(message);
        }
    }

    /** FRONT, SIDE_RIGHT, SIDE_LEFT, BACK or OTHER (any case; SIDE of older apps too); nothing = OTHER. */
    private static PhotoPose parsePose(String name) {
        if (name == null || name.isBlank()) {
            return PhotoPose.OTHER;
        }
        try {
            return PhotoPose.valueOf(name.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new BusinessException("La pose «" + name.trim() + "» no es válida (FRONT, SIDE_RIGHT, SIDE_LEFT, BACK u OTHER)");
        }
    }

    /** What the current client's check-in asks for (measurements only if the plan includes them). */
    public com.adrifit.backend.report.dto.ReportFormResponse formForCurrentClient() {
        Client client = clientService.getCurrentClient();
        boolean required = planHasMeasurements(client);
        return new com.adrifit.backend.report.dto.ReportFormResponse(required,
                required ? com.adrifit.backend.measure.BodyMeasures.INSTRUCTIONS : null,
                required ? com.adrifit.backend.measure.BodyMeasures.forSex(client.getSex()) : List.of());
    }

    private boolean planHasMeasurements(Client client) {
        return subscriptions.findByClientIdAndActiveTrue(client.getId())
                .map(s -> s.getPlan().isBodyMeasurements()).orElse(false);
    }

    /** Plans with measurements need every zone of the client's list (cm); other plans store none. */
    private java.util.Map<String, java.math.BigDecimal> checkMeasurements(Client client,
                                                                          java.util.Map<String, java.math.BigDecimal> given) {
        if (!planHasMeasurements(client)) {
            return java.util.Map.of();
        }
        java.util.Map<String, java.math.BigDecimal> values = given == null ? java.util.Map.of() : given;
        java.util.Map<String, java.math.BigDecimal> out = new java.util.LinkedHashMap<>();
        for (com.adrifit.backend.measure.BodyMeasures.Measure m : com.adrifit.backend.measure.BodyMeasures.forSex(client.getSex())) {
            java.math.BigDecimal cm = values.get(m.key());
            if (cm == null) {
                throw new BusinessException("Indica la medida «" + m.label() + "» en cm");
            }
            if (cm.compareTo(java.math.BigDecimal.valueOf(15)) < 0 || cm.compareTo(java.math.BigDecimal.valueOf(250)) > 0) {
                throw new BusinessException("«" + m.label() + "»: revisa la medida (en cm)");
            }
            out.put(m.key(), cm.stripTrailingZeros());
        }
        return out;
    }

    public List<WeeklyReportResponse> findAll() {
        return withPhotos(reportRepository.findAllByOrderByCreatedAtDesc());
    }

    public List<WeeklyReportResponse> findPending() {
        return withPhotos(reportRepository.findByStatusOrderByCreatedAtDesc(ReportStatus.PENDING));
    }

    private List<WeeklyReportResponse> withPhotos(List<WeeklyReport> reports) {
        java.util.Map<Long, List<PhotoResponse>> photos = photoService.findForReports(
                reports.stream().map(WeeklyReport::getId).toList());
        return reports.stream()
                .map(r -> reportMapper.toResponse(r, photos.getOrDefault(r.getId(), List.of())))
                .toList();
    }

    public List<WeeklyReportResponse> findByCurrentClient() {
        return findByClientId(clientService.getCurrentClientId());
    }

    public List<WeeklyReportResponse> findByClientId(Long clientId) {
        clientService.assertCanAccess(clientId);
        return withPhotos(reportRepository.findByClient_IdOrderByCreatedAtDesc(clientId));
    }

    public WeeklyReportResponse findById(Long id) {
        WeeklyReport report = getReportOrThrow(id);
        assertCanAccessReport(report);
        return withPhotos(List.of(report)).get(0);
    }

    @Transactional
    public WeeklyReportResponse update(Long id, UpdateWeeklyReportRequest request) {
        WeeklyReport report = getReportOrThrow(id);
        assertCanAccessReport(report);
        assertClientCanModify(report);
        report.setWeight(request.weight());
        report.setWaist(request.waist());
        report.setBodyFat(request.bodyFat());
        report.setEnergyLevel(request.energyLevel());
        report.setDietAdherence(request.dietAdherence());
        report.setTrainingAdherence(request.trainingAdherence());
        report.setComments(request.comments());
        return withPhotos(List.of(reportRepository.save(report))).get(0);
    }

    @Transactional
    public void delete(Long id) {
        WeeklyReport report = getReportOrThrow(id);
        assertCanAccessReport(report);
        assertClientCanModify(report);
        reportRepository.delete(report);
    }

    @Transactional
    public WeeklyReportResponse setCoachFeedback(Long id, CoachFeedbackRequest request) {
        WeeklyReport report = getReportOrThrow(id);
        boolean firstReview = report.getStatus() != ReportStatus.REVIEWED;
        report.setCoachFeedback(request.coachFeedback());
        report.setStatus(ReportStatus.REVIEWED);
        report.setReviewedAt(Instant.now(clock));
        WeeklyReport saved = reportRepository.save(report);

        Client client = report.getClient();
        events.publishEvent(new ReportReviewedEvent(client.getId(), saved.getId()));
        return withPhotos(List.of(saved)).get(0);
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        reportRepository.deleteAll(reportRepository.findByClient_Id(event.clientId()));
    }

    private WeeklyReport getReportOrThrow(Long id) {
        String notFound = "No se ha encontrado el seguimiento (puede que se haya eliminado)";
        WeeklyReport report = reportRepository.findById(id).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireClientSpace(report.getClient().getId(), notFound);
        return report;
    }

    private void assertCanAccessReport(WeeklyReport report) {
        clientService.assertCanAccess(report.getClient().getId());
    }

    /** Once the trainer has reviewed a report the client can no longer change it. */
    private void assertClientCanModify(WeeklyReport report) {
        if (!SecurityUtils.isTrainer() && report.getStatus() == ReportStatus.REVIEWED) {
            throw new BusinessException("Este seguimiento ya ha sido revisado y no se puede modificar");
        }
    }
}
