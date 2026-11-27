package com.adrifit.backend.email.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.email.domain.EmailMessage;
import com.adrifit.backend.email.domain.EmailStatus;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.dto.EmailPreviewRequest;
import com.adrifit.backend.email.dto.EmailPreviewResponse;
import com.adrifit.backend.email.dto.EmailResponse;
import com.adrifit.backend.email.dto.SendEmailRequest;
import com.adrifit.backend.email.repository.EmailMessageRepository;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import com.adrifit.backend.subscription.repository.SubscriptionRepository;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Every email is first stored in the outbox (email_messages) as part of the business transaction
 * and delivered only after that transaction commits, so a rolled back operation never sends mail.
 * The stored copy hides the links that let someone in and temporary passwords (EmailSecrets): the
 * complete body is only kept in memory until it is delivered.
 */
@Service
@Transactional(readOnly = true)
public class EmailService {

    private static final Logger log = LoggerFactory.getLogger(EmailService.class);

    private final EmailMessageRepository repository;
    private final EmailSender sender;
    private final EmailTemplates templates;
    private final ClientRepository clientRepository;
    private final UserRepository userRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final TransactionTemplate requiresNew;
    private final String from;
    private final org.springframework.jdbc.core.JdbcTemplate jdbc;
    private final com.adrifit.backend.common.space.SpaceGuard spaceGuard;
    private final Clock clock;

    public EmailService(EmailMessageRepository repository,
                        EmailSender sender,
                        EmailTemplates templates,
                        ClientRepository clientRepository,
                        UserRepository userRepository,
                        SubscriptionRepository subscriptionRepository,
                        PlatformTransactionManager transactionManager,
                        org.springframework.jdbc.core.JdbcTemplate jdbc,
                        com.adrifit.backend.common.space.SpaceGuard spaceGuard,
                        @Value("${adrifit.mail.from:AdriFitt <no-reply@adrifitt.app>}") String from,
                        Clock clock) {
        this.clock = clock;
        this.jdbc = jdbc;
        this.spaceGuard = spaceGuard;
        this.repository = repository;
        this.sender = sender;
        this.templates = templates;
        this.clientRepository = clientRepository;
        this.userRepository = userRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.requiresNew = new TransactionTemplate(transactionManager);
        this.requiresNew.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.from = from;
    }

    /**
     * Queues an email for a client. The html body must be complete (see {@link EmailTemplates}).
     * Silently skipped if the client has no user/email.
     */
    @Transactional
    public void sendToClient(Long clientId, EmailType type, String subject, String htmlBody) {
        Client client = clientRepository.findById(clientId).orElse(null);
        if (client == null) {
            return;
        }
        User user = userRepository.findById(client.getUserId()).orElse(null);
        if (user == null || user.getEmail() == null) {
            return;
        }
        queue(clientId, user.getEmail(), client.getFirstName() + " " + client.getLastName(), type, subject, htmlBody);
    }

    /** E-mail without a client that belongs to the test space (see SpaceContext). */
    private boolean inTestSpace(String toAddress) {
        if (com.adrifit.backend.common.space.SpaceContext.testTrainerNow()) {
            return true;
        }
        if (toAddress == null) {
            return false;
        }
        Integer n = jdbc.queryForObject("SELECT (SELECT COUNT(*) FROM leads WHERE sandbox = TRUE AND LOWER(email) = LOWER(?)) "
                + "+ (SELECT COUNT(*) FROM users WHERE sandbox = TRUE AND LOWER(email) = LOWER(?))", Integer.class, toAddress, toAddress);
        return n != null && n > 0;
    }

    @Transactional
    public EmailMessage queue(Long clientId, String toAddress, String toName, EmailType type,
                              String subject, String htmlBody) {
        EmailMessage message = repository.save(EmailMessage.builder()
                .clientId(clientId)
                .sandbox(clientId == null && inTestSpace(toAddress))
                .toAddress(toAddress)
                .toName(toName)
                .type(type)
                .subject(subject)
                .htmlBody(EmailSecrets.hide(htmlBody))
                .status(EmailStatus.QUEUED)
                .mode(sender.mode())
                .build());

        scheduleDispatch(message.getId(), htmlBody);
        return message;
    }

    /** Delivers after the surrounding transaction commits (straight away without one). */
    private void scheduleDispatch(Long id, String htmlBody) {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    dispatch(id, htmlBody);
                }
            });
        } else {
            dispatch(id, htmlBody);
        }
    }

    /** Delivers the complete body (with its links), not the stored copy. */
    private void dispatch(Long emailId, String htmlBody) {
        requiresNew.executeWithoutResult(status -> {
            EmailMessage message = repository.findById(emailId).orElse(null);
            if (message == null) {
                return;
            }
            try {
                sender.deliver(from, message.getToAddress(), message.getSubject(), htmlBody);
                message.setStatus("test".equals(sender.mode()) ? EmailStatus.TEST_CAPTURED : EmailStatus.SENT);
                message.setSentAt(Instant.now(clock));
            } catch (RuntimeException ex) {
                log.warn("Email {} to {} failed: {}", emailId, maskAddress(message.getToAddress()), ex.getMessage());
                message.setStatus(EmailStatus.FAILED);
                String error = ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage();
                message.setErrorMessage(error.length() > 1000 ? error.substring(0, 1000) : error);
            }
            repository.save(message);
        });
    }

    // ── Trainer API ─────────────────────────────────────────────────────────

    /** "test" or "smtp" (see EmailSender). */
    public String mode() {
        return sender.mode();
    }

    public List<EmailResponse> findAll(Long clientId) {
        List<EmailMessage> messages = clientId != null
                ? repository.findByClientIdOrderByCreatedAtDesc(clientId)
                : repository.findTop200ByOrderByCreatedAtDesc();
        return messages.stream().map(this::toResponse).toList();
    }

    public EmailResponse findById(Long id) {
        EmailMessage message = repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado el email"));
        spaceGuard.requireSpace(message.getClientId(), message.isSandbox(), "No se ha encontrado el email");
        return toResponse(message);
    }

    @Transactional
    public List<EmailResponse> sendCustom(SendEmailRequest request) {
        Set<Long> targetIds = new LinkedHashSet<>();
        if (request.clientIds() != null) {
            targetIds.addAll(request.clientIds());
        }
        if (request.allActiveClients()) {
            subscriptionRepository.findByStatus(SubscriptionStatus.ACTIVE)
                    .forEach(s -> targetIds.add(s.getClientId()));
        }
        if (targetIds.isEmpty()) {
            throw new BusinessException("Selecciona al menos un destinatario");
        }

        Map<Long, Client> clients = clientRepository.findAllById(targetIds).stream()
                .collect(Collectors.toMap(Client::getId, Function.identity()));
        for (Long clientId : targetIds) {
            Client client = clients.get(clientId);
            if (client == null) {
                throw new ResourceNotFoundException("No se ha encontrado el cliente (puede que se haya eliminado)");
            }
            spaceGuard.requireSameSpace(client.isSandbox(), "No se ha encontrado el cliente (puede que se haya eliminado)");
        }
        // Two queries for every recipient (users and plans), not two per recipient.
        Map<Long, User> users = userRepository.findAllById(clients.values().stream().map(Client::getUserId).toList()).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));
        Map<Long, String> plans = planNames(targetIds);
        List<EmailResponse> result = new ArrayList<>();
        for (Long clientId : targetIds) {
            Client client = clients.get(clientId);
            User user = users.get(client.getUserId());
            if (user == null || user.getEmail() == null) {
                continue;
            }
            String plan = plans.get(clientId);
            EmailMessage message = queue(clientId, user.getEmail(), client.getFirstName() + " " + client.getLastName(),
                    EmailType.CUSTOM, subjectOf(client, plan, request.subject()),
                    templates.custom(client.getFirstName(), plan, request.body()));
            result.add(toResponse(message));
        }
        return result;
    }

    /** A custom e-mail as this client would get it (variables replaced, AdriFitt template); nothing is stored. */
    public EmailPreviewResponse preview(EmailPreviewRequest request) {
        String notFound = "No se ha encontrado el cliente (puede que se haya eliminado)";
        Client client = clientRepository.findById(request.clientId()).orElseThrow(() -> new ResourceNotFoundException(notFound));
        spaceGuard.requireSameSpace(client.isSandbox(), notFound);
        User user = userRepository.findById(client.getUserId()).orElse(null);
        String plan = planNames(List.of(client.getId())).get(client.getId());
        return new EmailPreviewResponse(client.getId(), user == null ? null : user.getEmail(),
                client.getFirstName() + " " + client.getLastName(), subjectOf(client, plan, request.subject()),
                templates.custom(client.getFirstName(), plan, request.body()));
    }

    /**
     * Sends a failed e-mail again with its stored copy. The ones that carried a personal link or a temporary
     * password can't (the copy hides them): they are generated again from where they came from.
     */
    @Transactional
    public EmailResponse retry(Long id) {
        EmailMessage message = repository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado el email"));
        spaceGuard.requireSpace(message.getClientId(), message.isSandbox(), "No se ha encontrado el email");
        if (message.getStatus() != EmailStatus.FAILED) {
            throw new BusinessException("Solo se pueden reintentar los emails con error");
        }
        String body = message.getHtmlBody();
        if (body.contains(EmailSecrets.HIDDEN_LINK) || body.contains(EmailSecrets.HIDDEN_PASSWORD)) {
            throw new BusinessException("Este email llevaba un enlace personal o una contraseña que no se guardan: "
                    + "vuelve a generarlo desde donde salió (solicitud, cliente o contraseña)");
        }
        message.setStatus(EmailStatus.QUEUED);
        message.setErrorMessage(null);
        message.setSentAt(null);
        message.setMode(sender.mode());
        repository.save(message);
        scheduleDispatch(message.getId(), body);
        return toResponse(message);
    }

    private String subjectOf(Client client, String plan, String subject) {
        String s = templates.customSubject(client.getFirstName(), plan, subject);
        return s.length() > 300 ? s.substring(0, 300) : s;
    }

    /** Plan of each client's current subscription, in one query. */
    private Map<Long, String> planNames(java.util.Collection<Long> clientIds) {
        Map<Long, String> plans = new java.util.HashMap<>();
        if (clientIds.isEmpty()) {
            return plans;
        }
        String in = String.join(",", java.util.Collections.nCopies(clientIds.size(), "?"));
        jdbc.query("SELECT s.client_id, p.name FROM subscriptions s JOIN plans p ON p.id = s.plan_id "
                        + "WHERE s.active = TRUE AND s.client_id IN (" + in + ")",
                rs -> {
                    plans.put(rs.getLong(1), rs.getString(2));
                }, clientIds.toArray());
        return plans;
    }

    /**
     * GDPR: the e-mails sent to a deleted client go with him, and so do the ones sent to his address before he
     * was a client (request received, questionnaire...). Before, they stayed in the outbox without client.
     */
    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        // Without client, only those of his space: a test client must not take a real person's e-mails with him.
        jdbc.update("DELETE FROM email_messages WHERE client_id = ? OR (client_id IS NULL AND LOWER(to_address) = "
                        + "(SELECT LOWER(u.email) FROM users u WHERE u.id = ?) AND sandbox = (SELECT c.sandbox FROM clients c WHERE c.id = ?))",
                event.clientId(), event.userId(), event.clientId());
    }

    /**
     * GDPR storage limitation (RetentionService): stored copies of e-mails sent before {@code before}.
     *
     * @return how many were deleted
     */
    @Transactional
    public int purgeSentBefore(Instant before) {
        return jdbc.update("DELETE FROM email_messages WHERE created_at < ?", java.sql.Timestamp.from(before));
    }

    /** "j•••@gmail.com": enough to find the e-mail in the outbox, without the address in the logs. */
    static String maskAddress(String address) {
        if (address == null || !address.contains("@")) {
            return "•••";
        }
        int at = address.indexOf('@');
        return (at > 0 ? address.substring(0, 1) : "") + "•••" + address.substring(at);
    }

    private EmailResponse toResponse(EmailMessage m) {
        return new EmailResponse(m.getId(), m.getClientId(), m.getToAddress(), m.getToName(), m.getSubject(),
                m.getHtmlBody(), m.getType(), m.getStatus(), m.getMode(), m.getErrorMessage(),
                m.getCreatedAt(), m.getSentAt());
    }
}
