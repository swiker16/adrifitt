package com.adrifit.backend.clientimport;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientOnboardingService;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.clientimport.ImportDtos.Invite;
import com.adrifit.backend.clientimport.ImportDtos.Invites;
import com.adrifit.backend.clientimport.ImportDtos.SendRequest;
import com.adrifit.backend.clientimport.ImportDtos.SendResult;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.lead.questionnaire.QuestionnaireTemplateService;
import com.adrifit.backend.lead.service.LeadService;
import com.adrifit.backend.subscription.repository.SubscriptionRepository;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The «Enviar» of an import: imported clients get their account without any email, and once the
 * trainer has reviewed everything this sends each one the activation link (the same email as a client
 * accepted from a request: he chooses his own password), plus the initial questionnaire if the template
 * said so. Each client goes in its own transaction, so one failure doesn't stop the rest.
 */
@Service
public class ImportInviteService {

    private static final Logger log = LoggerFactory.getLogger(ImportInviteService.class);

    private final ClientRepository clientRepository;
    private final ClientService clientService;
    private final ClientOnboardingService onboarding;
    private final LeadService leadService;
    private final QuestionnaireTemplateService questionnaireTemplates;
    private final UserRepository userRepository;
    private final SubscriptionRepository subscriptionRepository;
    private final Clock clock;
    private final ImportInviteService self;

    public ImportInviteService(ClientRepository clientRepository, ClientService clientService,
                               ClientOnboardingService onboarding, LeadService leadService,
                               QuestionnaireTemplateService questionnaireTemplates, UserRepository userRepository,
                               SubscriptionRepository subscriptionRepository, Clock clock, @Lazy ImportInviteService self) {
        this.clientRepository = clientRepository;
        this.clientService = clientService;
        this.onboarding = onboarding;
        this.leadService = leadService;
        this.questionnaireTemplates = questionnaireTemplates;
        this.userRepository = userRepository;
        this.subscriptionRepository = subscriptionRepository;
        this.clock = clock;
        this.self = self;
    }

    /** Imported clients and where their activation is (the pending ones first). */
    @Transactional(readOnly = true)
    public Invites list() {
        Instant now = Instant.now(clock);
        List<Invite> out = new ArrayList<>();
        for (Client c : clientRepository.findByImportedAtIsNotNullOrderByImportedAtDescIdAsc()) {
            User user = userRepository.findById(c.getUserId()).orElse(null);
            if (user == null) continue;
            String status;
            if (c.isInvitePending()) {
                status = "PENDING";
            } else if (user.getActivationTokenHash() != null) {
                status = user.getActivationExpiresAt() != null && user.getActivationExpiresAt().isBefore(now) ? "EXPIRED" : "SENT";
            } else {
                status = "ACTIVE";
            }
            String plan = subscriptionRepository.findByClientIdAndActiveTrue(c.getId()).map(s -> s.getPlan().getName()).orElse(null);
            String questionnaire = c.getInviteQuestionnaire() == null ? null : questionnaireTemplates.byId(c.getInviteQuestionnaire())
                    .map(ImportParser::titleWithSex).orElse(null);
            out.add(new Invite(c.getId(), (c.getFirstName() + " " + c.getLastName()).trim(), user.getEmail(), plan, status,
                    c.getImportedAt(), "PENDING".equals(status) ? null : user.getActivationExpiresAt(), questionnaire));
        }
        out.sort((a, b) -> Boolean.compare(!"PENDING".equals(a.status()), !"PENDING".equals(b.status())));
        int pending = (int) out.stream().filter(i -> "PENDING".equals(i.status())).count();
        return new Invites(pending, out);
    }

    /** How many imported clients haven't been sent the activation yet (the «Enviar» notice). */
    @Transactional(readOnly = true)
    public long pendingCount() {
        return clientRepository.countByInvitePendingTrue();
    }

    public SendResult send(SendRequest request) {
        List<Long> ids = request.clientIds() == null || request.clientIds().isEmpty()
                ? self.pendingIds() : request.clientIds();
        if (ids.isEmpty()) {
            throw new BusinessException("No hay clientes importados pendientes de invitar.");
        }
        if (ids.size() > 500) {
            throw new BusinessException("Como mucho 500 clientes de una vez.");
        }
        String message = request.message() == null || request.message().isBlank() ? null : request.message().trim();
        int sent = 0;
        List<String> failed = new ArrayList<>();
        for (Long id : ids) {
            try {
                if (self.sendOne(id, message)) sent++;
            } catch (RuntimeException e) {
                log.warn("Activation of imported client {} not sent: {}", id, e.getMessage());
                failed.add(self.nameOf(id) + ": " + (e instanceof BusinessException ? e.getMessage() : "no se pudo enviar"));
            }
        }
        return new SendResult(sent, failed);
    }

    @Transactional(readOnly = true)
    public List<Long> pendingIds() {
        return clientRepository.findByInvitePendingTrueOrderByIdAsc().stream().map(Client::getId).toList();
    }

    @Transactional(readOnly = true)
    public String nameOf(Long id) {
        return clientRepository.findById(id).map(c -> (c.getFirstName() + " " + c.getLastName()).trim()).orElse("Cliente " + id);
    }

    /**
     * Activation link (a new one if he already had one) and, the first time, the questionnaire chosen in
     * the template. False when the account is already active: nothing to send.
     */
    @Transactional
    public boolean sendOne(Long clientId, String message) {
        Client client = clientService.getEntityById(clientId);
        if (client.getImportedAt() == null) {
            throw new BusinessException("No es un cliente importado");
        }
        User user = userRepository.findById(client.getUserId()).orElseThrow();
        boolean firstTime = client.isInvitePending();
        if (!firstTime && user.getActivationTokenHash() == null) {
            return false;
        }
        String plan = subscriptionRepository.findByClientIdAndActiveTrue(clientId).map(s -> s.getPlan().getName()).orElse(null);
        onboarding.sendImportActivation(clientId, user.getUsername(), plan, message);
        if (firstTime && client.getInviteQuestionnaire() != null
                && questionnaireTemplates.byId(client.getInviteQuestionnaire()).isPresent()) {
            leadService.sendToClient(clientId, client.getInviteQuestionnaire(), client.getSex());
        }
        client.setInvitePending(false);
        clientRepository.save(client);
        return true;
    }
}
