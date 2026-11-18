package com.adrifit.backend.lead.service;

import com.adrifit.backend.auth.service.AccountActivationService;
import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.dto.ClientCreatedResponse;
import com.adrifit.backend.client.dto.CreateClientRequest;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientOnboardingService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.IpKeys;
import com.adrifit.backend.common.security.SecureTokens;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.lead.domain.Lead;
import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.lead.dto.LeadDtos.ApproveRequest;
import com.adrifit.backend.lead.dto.LeadDtos.ContactRequest;
import com.adrifit.backend.lead.dto.LeadDtos.LeadCounts;
import com.adrifit.backend.lead.dto.LeadDtos.LeadDetail;
import com.adrifit.backend.lead.dto.LeadDtos.LeadSummary;
import com.adrifit.backend.lead.dto.LeadDtos.QuestionnaireInfo;
import com.adrifit.backend.lead.dto.Questionnaire;
import com.adrifit.backend.lead.repository.LeadRepository;
import com.adrifit.backend.notification.event.NotificationEvents.LeadReceived;
import com.adrifit.backend.notification.event.NotificationEvents.QuestionnaireCompleted;
import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.plan.repository.PlanRepository;
import com.adrifit.backend.subscription.repository.SubscriptionRepository;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * New client intake: public contact form → the trainer sends a questionnaire (or declines) →
 * the prospect answers → the trainer accepts (account + activation email) or declines.
 */
@Service
@Transactional(readOnly = true)
public class LeadService {

    static final Duration QUESTIONNAIRE_VALIDITY = Duration.ofDays(14);
    /** Contact form submissions allowed per IP and hour (spam protection). */
    private static final int MAX_PER_HOUR = 10;
    /** IPs remembered at most by that limit (memory bound). */
    private static final int MAX_IPS = 10_000;
    private static final EnumSet<LeadStatus> OPEN =
            EnumSet.of(LeadStatus.NEW, LeadStatus.QUESTIONNAIRE_SENT, LeadStatus.QUESTIONNAIRE_COMPLETED);

    private final LeadRepository repository;
    private final PlanRepository planRepository;
    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final ClientOnboardingService onboarding;
    private final AccountActivationService activation;
    private final EmailService emailService;
    private final EmailTemplates templates;
    private final ApplicationEventPublisher events;
    private final ObjectMapper objectMapper;
    private final com.adrifit.backend.lead.questionnaire.QuestionnaireSupport questionnaires;
    private final LeadPhotoService photos;
    private final com.adrifit.backend.common.space.SpaceContext space;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService questionnaireTemplates;
    private final String notifyEmail;
    private final SlidingWindowLimiter submissionsByIp;
    private final Clock clock;
    private final com.adrifit.backend.privacy.LegalProperties legal;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;

    public LeadService(LeadRepository repository, PlanRepository planRepository, UserRepository userRepository,
                       ClientRepository clientRepository, SubscriptionRepository subscriptionRepository,
                       ClientOnboardingService onboarding, AccountActivationService activation,
                       EmailService emailService, EmailTemplates templates, ApplicationEventPublisher events,
                       ObjectMapper objectMapper, com.adrifit.backend.lead.questionnaire.QuestionnaireSupport questionnaires,
                       LeadPhotoService photos,
                       com.adrifit.backend.common.space.SpaceContext space,
                       com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                       com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService questionnaireTemplates,
                       @Value("${adrifit.leads.notify-email:}") String notifyEmail,
                       Clock clock, com.adrifit.backend.privacy.LegalProperties legal,
                       org.springframework.jdbc.core.JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.legal = legal;
        this.clock = clock;
        this.submissionsByIp = new SlidingWindowLimiter(MAX_PER_HOUR, Duration.ofHours(1), MAX_IPS, clock);
        this.spaceGuard = spaceGuard;
        this.questionnaires = questionnaires;
        this.questionnaireTemplates = questionnaireTemplates;
        this.space = space;
        this.photos = photos;
        this.repository = repository;
        this.planRepository = planRepository;
        this.userRepository = userRepository;
        this.clientRepository = clientRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.onboarding = onboarding;
        this.activation = activation;
        this.emailService = emailService;
        this.templates = templates;
        this.events = events;
        this.objectMapper = objectMapper;
        this.notifyEmail = notifyEmail;
    }

    // ── Public: contact form ────────────────────────────────────────────────

    /**
     * Always answers the same way (no hint whether the email exists). Bots filling the honeypot
     * are silently ignored; an email that already has an open request is not duplicated.
     */
    @Transactional
    public void submitContact(ContactRequest request, String ip) {
        if (request.website() != null && !request.website().isBlank()) {
            return;
        }
        rateLimit(ip);
        String email = request.email().trim().toLowerCase();
        String firstName = request.firstName().trim();

        User existing = userRepository.findByEmail(email).orElse(null);
        // Test accounts never stop a real request (see SpaceContext.releaseEmailFromTestAccounts).
        if (existing != null && existing.getRole() == Role.CLIENT && !existing.isSandbox()) {
            emailService.queue(null, email, firstName, EmailType.LEAD_RECEIVED, "Ya tienes cuenta en AdriFitt",
                    templates.alreadyClient(firstName));
            return;
        }
        if (repository.existsByEmailIgnoreCaseAndStatusInAndSandboxFalse(email, OPEN)) {
            return;
        }
        Long planId = request.planId() != null && planRepository.existsById(request.planId()) ? request.planId() : null;
        Lead lead = repository.save(Lead.builder()
                .firstName(firstName)
                .lastName(request.lastName().trim())
                .email(email)
                .phone(blankToNull(request.phone()))
                .objective(request.objective().trim())
                .preferredPlanId(planId)
                .sex(request.sex())
                .status(LeadStatus.NEW)
                .consentAt(Instant.now(clock))
                .privacyVersion(legal.privacyVersion())
                .build());

        emailService.queue(null, email, lead.fullName(), EmailType.LEAD_RECEIVED, "Hemos recibido tu solicitud",
                templates.leadReceived(firstName));
        notifyTrainers(lead.isSandbox(), "Nueva solicitud de " + lead.fullName(), templates.leadNotification(lead.fullName(), email,
                lead.getPhone(), lead.getObjective(), planName(planId)));
        events.publishEvent(new LeadReceived(lead.getId(), lead.fullName(), lead.getObjective()));
    }

    // ── Public: questionnaire ───────────────────────────────────────────────

    public QuestionnaireInfo questionnaireInfo(String token) {
        Lead lead = byToken(token);
        if (lead == null) {
            return new QuestionnaireInfo(null, "CLOSED", null, null, null, null, false);
        }
        String state = switch (lead.getStatus()) {
            case QUESTIONNAIRE_SENT -> isExpired(lead) ? "EXPIRED" : "OPEN";
            case QUESTIONNAIRE_COMPLETED -> "COMPLETED";
            default -> "CLOSED";
        };
        return new QuestionnaireInfo(lead.getFirstName(), state, lead.getQuestionnaireExpiresAt(), lead.getPreferredPlanId(),
                lead.getLastName(), "OPEN".equals(state) ? templateOf(lead) : null, lead.isForClient());
    }

    /**
     * Answers plus the photos ({@code files}) and the slot of each one ({@code poses}, same order:
     * FRONT, SIDE, BACK or OTHER; missing = OTHER).
     */
    @Transactional
    public void submitQuestionnaire(String token, Questionnaire answers, List<org.springframework.web.multipart.MultipartFile> files,
                                    List<String> poses) {
        Lead lead = byToken(token);
        if (lead == null || lead.getStatus() != LeadStatus.QUESTIONNAIRE_SENT) {
            throw new ResourceNotFoundException("Este cuestionario ya no está disponible");
        }
        if (isExpired(lead)) {
            throw new BusinessException("El enlace ha caducado. Escríbenos para que te enviemos uno nuevo.");
        }
        if (answers.planId() != null && !planRepository.existsById(answers.planId())) {
            throw new BusinessException("El plan elegido no existe");
        }
        Questionnaire clean = questionnaires.validate(templateOf(lead), answers);
        List<LeadPhotoService.Upload> uploads = photos.validate(files, poses);
        lead.setQuestionnaireJson(questionnaires.write(clean));
        if (lead.getSex() == null) {
            lead.setSex(clean.sex());
        }
        lead.setQuestionnaireCompletedAt(Instant.now(clock));
        lead.setHealthConsentAt(Instant.now(clock));
        if (lead.isForClient()) {
            // Already a client: nothing to decide, it goes straight to his file.
            lead.setStatus(LeadStatus.ACCEPTED);
            lead.setDecidedAt(Instant.now(clock));
            lead.setQuestionnaireTokenHash(null);
        } else {
            lead.setStatus(LeadStatus.QUESTIONNAIRE_COMPLETED);
        }
        // The link stays readable ("ya lo has enviado") until the decision, but accepts no more answers.
        repository.save(lead);
        photos.store(lead.getId(), uploads);

        boolean flag = questionnaires.healthFlag(clean);
        emailService.queue(null, lead.getEmail(), lead.fullName(), EmailType.LEAD_RECEIVED, "Cuestionario recibido",
                templates.questionnaireReceived(lead.getFirstName()));
        notifyTrainers(lead.isSandbox(), lead.fullName() + " ha completado el cuestionario",
                templates.questionnaireCompletedNotification(lead.fullName(), flag));
        events.publishEvent(new QuestionnaireCompleted(lead.getId(), lead.fullName(), flag, lead.isSandbox(),
                lead.isForClient() ? lead.getClientId() : null));
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    public List<LeadSummary> findAll(LeadStatus status) {
        List<Lead> leads = status == null ? repository.findAllByForClientFalseOrderByCreatedAtDesc()
                : repository.findByStatusAndForClientFalseOrderByCreatedAtDesc(status);
        Map<Long, String> names = planNames(leads);
        // Many requests come without a plan: no lookup with a null key (Map.of() does not allow it).
        return leads.stream().map(l -> toSummary(l, l.getPreferredPlanId() == null ? null : names.get(l.getPreferredPlanId()))).toList();
    }

    /** Names of the plans the leads are interested in, in one query (not one per lead). */
    private Map<Long, String> planNames(List<Lead> leads) {
        List<Long> ids = leads.stream().map(Lead::getPreferredPlanId).filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        return planRepository.findAllById(ids).stream().collect(Collectors.toMap(Plan::getId, Plan::getName));
    }

    public LeadDetail findById(Long id) {
        return toDetail(getOrThrow(id));
    }

    public LeadCounts counts() {
        return new LeadCounts(repository.countByStatusAndForClientFalse(LeadStatus.NEW),
                repository.countByStatusAndForClientFalse(LeadStatus.QUESTIONNAIRE_SENT),
                repository.countByStatusAndForClientFalse(LeadStatus.QUESTIONNAIRE_COMPLETED),
                repository.countByStatusAndForClientFalse(LeadStatus.ACCEPTED),
                repository.countByStatusAndForClientFalse(LeadStatus.REJECTED));
    }

    /** Requests that need the trainer: new ones and answered questionnaires. */
    public long countPending() {
        return repository.countByStatusAndForClientFalse(LeadStatus.NEW)
                + repository.countByStatusAndForClientFalse(LeadStatus.QUESTIONNAIRE_COMPLETED);
    }

    /** First filter passed: email the questionnaire link (also used to resend a new link). */
    @Transactional
    public LeadDetail sendQuestionnaire(Long id, String message, String template) {
        Lead lead = getOrThrow(id);
        if (lead.getStatus() != LeadStatus.NEW && lead.getStatus() != LeadStatus.QUESTIONNAIRE_SENT) {
            throw new BusinessException("Solo se envía el cuestionario a solicitudes nuevas o pendientes de responder");
        }
        if (template != null && questionnaireTemplates.byId(template).isEmpty()) {
            throw new BusinessException("Ese cuestionario no existe");
        }
        String token = SecureTokens.generate();
        Instant expires = Instant.now(clock).plus(QUESTIONNAIRE_VALIDITY);
        lead.setQuestionnaireTokenHash(SecureTokens.hash(token));
        lead.setQuestionnaireSentAt(Instant.now(clock));
        lead.setQuestionnaireExpiresAt(expires);
        lead.setStatus(LeadStatus.QUESTIONNAIRE_SENT);
        lead.setQuestionnaireTemplate(template != null ? template : suggestedTemplate(lead));
        lead.setDecisionMessage(blankToNull(message));
        repository.save(lead);
        emailService.queue(null, lead.getEmail(), lead.fullName(), EmailType.QUESTIONNAIRE_INVITE,
                // Personal, transactional subject: "Cuéntanos más sobre ti · AdriFitt" went to Gmail's Promotions.
                lead.getFirstName() + ", tu cuestionario para empezar con Adri",
                templates.questionnaireInvite(lead.getFirstName(), templates.link("/cuestionario/" + token),
                        LocalDate.ofInstant(expires, clock.getZone()), message));
        return toDetail(lead);
    }

    @Transactional
    public LeadDetail reject(Long id, String message) {
        Lead lead = getOrThrow(id);
        if (!OPEN.contains(lead.getStatus())) {
            throw new BusinessException("Esta solicitud ya está cerrada");
        }
        lead.setStatus(LeadStatus.REJECTED);
        lead.setQuestionnaireTokenHash(null);
        lead.setDecisionMessage(blankToNull(message));
        lead.setDecidedAt(Instant.now(clock));
        repository.save(lead);
        emailService.queue(null, lead.getEmail(), lead.fullName(), EmailType.LEAD_REJECTED, "Sobre tu solicitud en AdriFitt",
                templates.leadRejected(lead.getFirstName(), message));
        return toDetail(lead);
    }

    /** Accept after reading the questionnaire: creates the client and emails the activation link. */
    @Transactional
    public LeadDetail approve(Long id, ApproveRequest request) {
        Lead lead = getOrThrow(id);
        if (lead.getStatus() != LeadStatus.QUESTIONNAIRE_COMPLETED) {
            throw new BusinessException("Primero el cliente debe completar el cuestionario");
        }
        if (!lead.isSandbox()) {
            space.releaseEmailFromTestAccounts(lead.getEmail());
        }
        if (userRepository.existsByEmail(lead.getEmail())) {
            throw new BusinessException("Ya existe una cuenta con el email " + lead.getEmail());
        }
        Questionnaire q = questionnaires.read(lead.getQuestionnaireJson());
        BillingPeriod period = request.billingPeriod() != null ? request.billingPeriod()
                : q != null && q.billingPeriod() != null ? q.billingPeriod() : BillingPeriod.MONTHLY;
        ClientCreatedResponse created = onboarding.createFromLead(new CreateClientRequest(
                lead.getFirstName(), lead.getLastName(),
                lead.getPhone() != null ? lead.getPhone() : "-",
                q != null ? q.birthDate() : LocalDate.of(1990, 1, 1),
                objectiveOf(lead, q), lead.getEmail(), request.planId(), null, period,
                request.customPrice(), blankToNull(request.customPriceNote()), questionnaires.clientNotes(q), null, null), request.message());
        // Sex decides which body measurements the check-ins ask for; the questionnaire photos go to the gallery.
        String sex = q != null && q.sex() != null ? q.sex() : lead.getSex();
        clientRepository.findById(created.client().id()).ifPresent(c -> {
            c.setSex(sex);
            clientRepository.save(c);
        });
        photos.copyToClient(lead.getId(), created.client().id(),
                lead.getQuestionnaireCompletedAt() != null ? LocalDate.ofInstant(lead.getQuestionnaireCompletedAt(), clock.getZone()) : LocalDate.now(clock));

        lead.setStatus(LeadStatus.ACCEPTED);
        lead.setQuestionnaireTokenHash(null);
        lead.setClientId(created.client().id());
        lead.setDecisionMessage(blankToNull(request.message()));
        lead.setDecidedAt(Instant.now(clock));
        repository.save(lead);
        return toDetail(lead);
    }

    @Transactional
    public void resendActivation(Long id) {
        Lead lead = getOrThrow(id);
        if (lead.getStatus() != LeadStatus.ACCEPTED || lead.getClientId() == null) {
            throw new BusinessException("Esta solicitud no tiene una cuenta pendiente de activar");
        }
        Client client = clientRepository.findById(lead.getClientId())
                .orElseThrow(() -> new BusinessException("El cliente ya no existe"));
        if (!activation.isPending(client.getUserId())) {
            throw new BusinessException("La cuenta ya está activada");
        }
        User user = userRepository.findById(client.getUserId()).orElseThrow();
        String plan = subscriptionRepository.findByClientIdAndActiveTrue(client.getId())
                .map(s -> s.getPlan().getName()).orElse(null);
        onboarding.sendActivation(client.getId(), user.getUsername(), plan, lead.getDecisionMessage());
    }

    @Transactional
    public LeadDetail updateNote(Long id, String note) {
        Lead lead = getOrThrow(id);
        lead.setTrainerNote(blankToNull(note));
        return toDetail(repository.save(lead));
    }

    /** GDPR: remove the request and its health answers. */
    @Transactional
    public void delete(Long id) {
        Lead lead = getOrThrow(id);
        photos.deleteAll(lead.getId());
        repository.delete(lead);
    }

    /**
     * GDPR: a deleted client takes his requests and initial questionnaires with him (health answers, photos,
     * contact details); before, they stayed without client.
     */
    @org.springframework.context.event.EventListener
    @Transactional
    public void onClientDeleted(com.adrifit.backend.common.event.ClientDeletedEvent event) {
        // His requests (linked) and earlier ones with his e-mail that never got linked (rejected, duplicated...),
        // only in his space: a test client must not take real requests with him.
        photos.deleteLeads(jdbc.queryForList("""
                SELECT l.id FROM leads l
                WHERE l.client_id = ?
                   OR (l.client_id IS NULL
                       AND LOWER(l.email) = (SELECT LOWER(u.email) FROM users u WHERE u.id = ?)
                       AND l.sandbox = (SELECT c.sandbox FROM clients c WHERE c.id = ?))
                """, Long.class, event.clientId(), event.userId(), event.clientId()));
    }

    /**
     * GDPR storage limitation (RetentionService): requests without client (never accepted, rejected, expired)
     * untouched since {@code before} are deleted with their questionnaire and photos.
     *
     * @return how many were deleted
     */
    @Transactional
    public int purgeInactiveBefore(Instant before) {
        List<Long> stale = jdbc.queryForList("SELECT id FROM leads WHERE client_id IS NULL AND updated_at < ?", Long.class,
                java.sql.Timestamp.from(before));
        photos.deleteLeads(stale);
        return stale.size();
    }

    public LeadPhotoService.Content photo(Long leadId, Long photoId) {
        getOrThrow(leadId);
        return photos.open(leadId, photoId);
    }

    /** Initial questionnaire of a client (shown in the client file). */
    // ── Questionnaire of an existing client ────────────────────────────────

    /**
     * Client created by hand: account, plan and welcome email as always, plus the initial
     * questionnaire, which can't be skipped (the trainer chooses which one).
     */
    @Transactional
    public ClientCreatedResponse createClientWithQuestionnaire(CreateClientRequest request) {
        String template = request.questionnaireTemplate();
        if (template == null || template.isBlank() || questionnaireTemplates.byId(template).isEmpty()) {
            throw new BusinessException("Elige el cuestionario que le envías");
        }
        ClientCreatedResponse created = onboarding.create(request);
        sendToClient(created.client().id(), template, request.sex());
        return created;
    }

    /** Emails the questionnaire to a client (a new link if one is already waiting). */
    @Transactional
    public com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus sendToClient(Long clientId, String template, String sex) {
        spaceGuard.requireClientSpace(clientId, "Cliente no encontrado");
        Client client = clientRepository.findById(clientId).orElseThrow(() -> new ResourceNotFoundException("Cliente no encontrado"));
        if (template == null || questionnaireTemplates.byId(template).isEmpty()) {
            throw new BusinessException("Ese cuestionario no existe");
        }
        User user = userRepository.findById(client.getUserId())
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado el usuario de este cliente"));
        Lead lead = repository.findFirstByClientIdOrderByCreatedAtDesc(clientId)
                .filter(l -> l.isForClient() && l.getStatus() == LeadStatus.QUESTIONNAIRE_SENT)
                .orElseGet(() -> repository.save(Lead.builder()
                        .firstName(client.getFirstName())
                        .lastName(client.getLastName())
                        .email(user.getEmail())
                        .phone(client.getPhone())
                        .objective(client.getObjective() != null && !client.getObjective().isBlank()
                                ? client.getObjective() : "Cliente dado de alta por el entrenador")
                        .preferredPlanId(subscriptionRepository.findByClientIdAndActiveTrue(clientId)
                                .map(s -> s.getPlan() != null ? s.getPlan().getId() : null).orElse(null))
                        .sex(sex)
                        .status(LeadStatus.NEW)
                        .clientId(clientId)
                        .forClient(true)
                        .consentAt(Instant.now(clock))
                        .sandbox(client.isSandbox())
                        .build()));
        if (sex != null) {
            lead.setSex(sex);
        }
        sendQuestionnaire(lead.getId(), null, template);
        return clientQuestionnaireStatus(clientId);
    }

    /** Where the initial questionnaire of a client is (for his file). */
    public com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus clientQuestionnaireStatus(Long clientId) {
        spaceGuard.requireClientSpace(clientId, "Cliente no encontrado");
        return repository.findFirstByClientIdOrderByCreatedAtDesc(clientId).map(l -> {
            Questionnaire q = questionnaires.read(l.getQuestionnaireJson());
            String state = q != null ? "COMPLETED"
                    : l.getStatus() == LeadStatus.QUESTIONNAIRE_SENT ? (isExpired(l) ? "EXPIRED" : "SENT") : "NONE";
            return new com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus(state, l.getQuestionnaireTemplate(),
                    l.getQuestionnaireSentAt(), l.getQuestionnaireExpiresAt(), l.getQuestionnaireCompletedAt(),
                    q != null && questionnaires.healthFlag(q));
        }).orElse(new com.adrifit.backend.lead.dto.LeadDtos.ClientQuestionnaireStatus("NONE", null, null, null, null, false));
    }

    /** The logged-in client's pending questionnaire, if any (the app asks him to answer it). */
    public boolean myQuestionnairePending() {
        return myPendingLead() != null;
    }

    /**
     * A fresh link to answer the pending questionnaire from the app (the emailed one stops working:
     * only one link is valid at a time).
     */
    @Transactional
    public com.adrifit.backend.lead.dto.LeadDtos.QuestionnaireLink myQuestionnaireLink() {
        Lead lead = myPendingLead();
        if (lead == null) {
            throw new ResourceNotFoundException("No tienes ningún cuestionario pendiente");
        }
        String token = SecureTokens.generate();
        lead.setQuestionnaireTokenHash(SecureTokens.hash(token));
        Instant expires = Instant.now(clock).plus(QUESTIONNAIRE_VALIDITY);
        if (lead.getQuestionnaireExpiresAt() == null || lead.getQuestionnaireExpiresAt().isBefore(expires)) {
            lead.setQuestionnaireExpiresAt(expires);
        }
        repository.save(lead);
        return new com.adrifit.backend.lead.dto.LeadDtos.QuestionnaireLink("/cuestionario/" + token);
    }

    private Lead myPendingLead() {
        User user = userRepository.findByUsername(com.adrifit.backend.common.security.SecurityUtils.getCurrentUsername()).orElse(null);
        if (user == null) {
            return null;
        }
        return clientRepository.findByUserId(user.getId())
                .flatMap(c -> repository.findFirstByClientIdOrderByCreatedAtDesc(c.getId()))
                .filter(l -> l.isForClient() && l.getStatus() == LeadStatus.QUESTIONNAIRE_SENT)
                .orElse(null);
    }

    public com.adrifit.backend.lead.dto.QuestionnaireView questionnaireOfClient(Long clientId) {
        return repository.findFirstByClientIdOrderByCreatedAtDesc(clientId)
                .map(this::viewOf)
                .orElse(null);
    }

    /** Questionnaire sent to the lead (the suggested one for requests from before the templates). */
    private com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.Template templateOf(Lead lead) {
        String id = lead.getQuestionnaireTemplate() != null ? lead.getQuestionnaireTemplate() : suggestedTemplate(lead);
        return questionnaireTemplates.byId(id)
                .orElseGet(() -> questionnaireTemplates.byId("BASICO").orElseThrow());
    }

    /** Premium (by sex) when the preferred plan includes body measurements, the basic one otherwise. */
    private String suggestedTemplate(Lead lead) {
        boolean measurements = lead.getPreferredPlanId() != null && planRepository.findById(lead.getPreferredPlanId())
                .map(Plan::isBodyMeasurements).orElse(false);
        return com.adrifit.backend.lead.questionnaire.QuestionnaireTemplates.choose(measurements, lead.getSex());
    }

    private com.adrifit.backend.lead.dto.QuestionnaireView viewOf(Lead lead) {
        Questionnaire q = questionnaires.read(lead.getQuestionnaireJson());
        return q == null ? null : questionnaires.view(q, planName(q.planId()), photos.list(lead.getId()));
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    private void rateLimit(String ip) {
        if (!submissionsByIp.tryAcquire(IpKeys.of(ip))) {
            throw new BusinessException("Has enviado demasiadas solicitudes. Inténtalo más tarde.");
        }
    }

    /** To the trainer(s) of the request's space (website requests are the real trainer's). */
    private void notifyTrainers(boolean sandbox, String subject, String html) {
        if (!sandbox && !isBlank(notifyEmail)) {
            emailService.queue(null, notifyEmail.trim(), "AdriFitt", EmailType.LEAD_NOTIFICATION, subject, html);
            return;
        }
        userRepository.findByRoleAndSandbox(Role.TRAINER, sandbox).forEach(t ->
                emailService.queue(null, t.getEmail(), t.getUsername(), EmailType.LEAD_NOTIFICATION, subject, html));
    }

    private Lead byToken(String token) {
        if (isBlank(token)) {
            return null;
        }
        return repository.findByQuestionnaireTokenHash(SecureTokens.hash(token)).orElse(null);
    }

    private boolean isExpired(Lead lead) {
        return lead.getQuestionnaireExpiresAt() != null && lead.getQuestionnaireExpiresAt().isBefore(Instant.now(clock));
    }

    private Lead getOrThrow(Long id) {
        Lead lead = repository.findById(id).orElseThrow(() -> new ResourceNotFoundException("Solicitud no encontrada: " + id));
        spaceGuard.requireSameSpace(lead.isSandbox(), "Solicitud no encontrada: " + id);
        return lead;
    }

    private String planName(Long planId) {
        return planId == null ? null : planRepository.findById(planId).map(Plan::getName).orElse(null);
    }

    private String objectiveOf(Lead lead, Questionnaire q) {
        String goal = questionnaires.objective(q);
        String text = goal != null && !goal.isBlank() ? goal : lead.getObjective();
        return text.length() > 255 ? text.substring(0, 252) + "…" : text;
    }

    private LeadSummary toSummary(Lead l) {
        return toSummary(l, planName(l.getPreferredPlanId()));
    }

    private LeadSummary toSummary(Lead l, String planName) {
        Questionnaire q = questionnaires.read(l.getQuestionnaireJson());
        return new LeadSummary(l.getId(), l.getFirstName(), l.getLastName(), l.getEmail(), l.getPhone(), l.getObjective(),
                l.getPreferredPlanId(), planName, l.getStatus(), l.getCreatedAt(),
                l.getQuestionnaireSentAt(), l.getQuestionnaireCompletedAt(), l.getDecidedAt(), l.getClientId(), questionnaires.healthFlag(q),
                l.getQuestionnaireExpiresAt(), questionnaireExpired(l));
    }

    private boolean questionnaireExpired(Lead l) {
        return l.getStatus() == LeadStatus.QUESTIONNAIRE_SENT && isExpired(l);
    }

    private LeadDetail toDetail(Lead l) {
        boolean pending = false;
        if (l.getStatus() == LeadStatus.ACCEPTED && l.getClientId() != null) {
            pending = clientRepository.findById(l.getClientId()).map(c -> activation.isPending(c.getUserId())).orElse(false);
        }
        return new LeadDetail(toSummary(l), viewOf(l), l.getSex(), l.getQuestionnaireTemplate(), suggestedTemplate(l),
                questionnaireExpired(l), l.getQuestionnaireExpiresAt(),
                l.getTrainerNote(), l.getDecisionMessage(), pending);
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    private static String blankToNull(String s) {
        return isBlank(s) ? null : s.trim();
    }
}
