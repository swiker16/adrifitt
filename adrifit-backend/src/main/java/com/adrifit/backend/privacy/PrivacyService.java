package com.adrifit.backend.privacy;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.event.ClientAccountDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.privacy.PrivacyDtos.AcceptRequest;
import com.adrifit.backend.privacy.PrivacyDtos.LegalInfo;
import com.adrifit.backend.privacy.PrivacyDtos.PrivacyStatus;
import com.adrifit.backend.task.domain.TaskPriority;
import com.adrifit.backend.task.domain.TaskStatus;
import com.adrifit.backend.task.domain.TaskType;
import com.adrifit.backend.task.domain.TrainerTask;
import com.adrifit.backend.task.repository.TrainerTaskRepository;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import com.adrifit.backend.user.service.UserService;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * GDPR records and requests of the clients: acceptance of the privacy policy (with its version) and explicit
 * consent for health data (art. 7.1 and 9.2.a), and the request to delete their data (art. 17), which the
 * trainer must answer within one month (art. 12.3).
 */
@Service
@Transactional(readOnly = true)
public class PrivacyService {

    static final String DELETION_TASK_TITLE = "Solicitud de supresión de datos (RGPD)";

    private final LegalProperties legal;
    private final RetentionProperties retention;
    private final UserService userService;
    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final TrainerTaskRepository tasks;
    private final EmailService emailService;
    private final EmailTemplates templates;
    private final Clock clock;

    public PrivacyService(LegalProperties legal, RetentionProperties retention, UserService userService,
                          UserRepository userRepository, ClientRepository clientRepository, TrainerTaskRepository tasks,
                          EmailService emailService, EmailTemplates templates, Clock clock) {
        this.legal = legal;
        this.retention = retention;
        this.userService = userService;
        this.userRepository = userRepository;
        this.clientRepository = clientRepository;
        this.tasks = tasks;
        this.emailService = emailService;
        this.templates = templates;
        this.clock = clock;
    }

    public LegalInfo legalInfo() {
        return new LegalInfo(legal.configured(), trim(legal.ownerName()), trim(legal.taxId()), trim(legal.address()),
                trim(legal.email()), trim(legal.phone()), legal.privacyVersion(), legal.hostingProvider(),
                legal.emailProvider(), legal.minimumAge(), retention.leadsMonths(), retention.emailsMonths(),
                retention.formerClientsMonths());
    }

    public String currentVersion() {
        return legal.privacyVersion();
    }

    /** Clients must have accepted the current policy and the health-data consent; trainers don't. */
    public boolean hasAccepted(User user) {
        return user.getRole() != Role.CLIENT
                || (legal.privacyVersion().equals(user.getPrivacyVersion()) && user.getHealthConsentAt() != null);
    }

    public PrivacyStatus myStatus() {
        return status(userService.getCurrentUser());
    }

    @Transactional
    public PrivacyStatus accept(AcceptRequest request) {
        User user = requireClient();
        if (!request.acceptPrivacy() || !request.healthConsent()) {
            throw new BusinessException("Tienes que aceptar la política de privacidad y el tratamiento de tus datos de salud");
        }
        Instant now = Instant.now(clock);
        user.setPrivacyVersion(legal.privacyVersion());
        user.setPrivacyAcceptedAt(now);
        user.setHealthConsentAt(now);
        return status(userRepository.save(user));
    }

    /**
     * Right to erasure from the app: the trainer gets a high-priority task with the legal deadline and an
     * e-mail; the client gets a confirmation. Asking again while it is pending changes nothing.
     */
    @Transactional
    public PrivacyStatus requestDeletion(String reason) {
        User user = requireClient();
        if (user.getDeletionRequestedAt() != null) {
            return status(user);
        }
        Client client = clientRepository.findByUserId(user.getId())
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado tu ficha de cliente"));
        Instant now = Instant.now(clock);
        user.setDeletionRequestedAt(now);
        userRepository.save(user);

        LocalDate deadline = deadline(now);
        String name = (client.getFirstName() + " " + client.getLastName()).trim();
        String cleanReason = reason == null || reason.isBlank() ? null : reason.trim();
        tasks.save(TrainerTask.builder()
                .title(DELETION_TASK_TITLE)
                .description(name + " ha pedido desde la app que se borren su cuenta y sus datos (art. 17 RGPD). "
                        + "Plazo legal: " + deadline + ". Guarda fuera de la app los datos de facturación que debas "
                        + "conservar y elimina el cliente desde su ficha."
                        + (cleanReason != null ? " Motivo: " + cleanReason : ""))
                .clientId(client.getId())
                .type(TaskType.OTHER)
                .priority(TaskPriority.HIGH)
                .status(TaskStatus.PENDING)
                .dueDate(deadline)
                .autoGenerated(true)
                .sandbox(client.isSandbox())
                .build());

        String html = templates.deletionRequestNotification(name, cleanReason, deadline);
        userRepository.findByRoleAndSandbox(Role.TRAINER, client.isSandbox()).forEach(t ->
                emailService.queue(null, t.getEmail(), t.getUsername(), EmailType.CUSTOM,
                        name + " ha pedido borrar sus datos", html));
        emailService.queue(client.getId(), user.getEmail(), client.getFirstName(), EmailType.CUSTOM,
                "Hemos recibido tu solicitud de supresión de datos",
                templates.deletionRequestReceived(client.getFirstName(), deadline));
        return status(user);
    }

    /** The request was carried out: the (former) client is told. */
    @EventListener
    @Transactional
    public void onAccountDeleted(ClientAccountDeletedEvent event) {
        emailService.queue(null, event.email(), event.firstName(), EmailType.CUSTOM,
                "Tu cuenta de AdriFitt se ha eliminado", templates.accountDeleted(event.firstName()));
    }

    private PrivacyStatus status(User user) {
        Instant requested = user.getDeletionRequestedAt();
        return new PrivacyStatus(legal.privacyVersion(), user.getPrivacyVersion(), user.getPrivacyAcceptedAt(),
                user.getHealthConsentAt(), hasAccepted(user), requested, requested == null ? null : deadline(requested));
    }

    private LocalDate deadline(Instant requestedAt) {
        return LocalDate.ofInstant(requestedAt, clock.getZone()).plusMonths(1);
    }

    private User requireClient() {
        User user = userService.getCurrentUser();
        if (user.getRole() != Role.CLIENT) {
            throw new BusinessException("Solo los clientes pueden hacer esto");
        }
        return user;
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
