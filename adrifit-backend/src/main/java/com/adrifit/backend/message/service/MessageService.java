package com.adrifit.backend.message.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.message.domain.Message;
import com.adrifit.backend.message.dto.MessageDtos.ConversationResponse;
import com.adrifit.backend.message.dto.MessageDtos.ConversationSummary;
import com.adrifit.backend.message.dto.MessageDtos.MessageResponse;
import com.adrifit.backend.message.dto.MessageDtos.MyConversationResponse;
import com.adrifit.backend.message.repository.MessageRepository;
import com.adrifit.backend.message.stream.ChatEvents;
import com.adrifit.backend.message.stream.ChatStreamHub;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.service.UserService;
import java.time.Clock;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Client ⇄ trainer chat. Sending is only possible while the client's ACTIVE plan has
 * {@code messagingEnabled}. The trainer can always read the history. New messages, reads and
 * "escribiendo…" also go out in real time through the message stream (ChatStreamHub).
 */
@Service
@Transactional(readOnly = true)
public class MessageService {

    private static final String NOT_INCLUDED = "Tu plan actual no incluye mensajería con el entrenador";
    private static final String NOT_INCLUDED_TRAINER = "El plan de este cliente no incluye mensajería";

    private final MessageRepository repository;
    private final ClientService clientService;
    private final ClientRepository clientRepository;
    private final SubscriptionService subscriptionService;
    private final UserService userService;
    private final org.springframework.context.ApplicationEventPublisher events;
    private final Clock clock;
    private final ChatStreamHub stream;

    public MessageService(MessageRepository repository,
                          ClientService clientService,
                          ClientRepository clientRepository,
                          SubscriptionService subscriptionService,
                          UserService userService,
                          org.springframework.context.ApplicationEventPublisher events,
                          Clock clock,
                          ChatStreamHub stream) {
        this.clock = clock;
        this.stream = stream;
        this.events = events;
        this.repository = repository;
        this.clientService = clientService;
        this.clientRepository = clientRepository;
        this.subscriptionService = subscriptionService;
        this.userService = userService;
    }

    // ── Client ──────────────────────────────────────────────────────────────

    public MyConversationResponse getMine() {
        Client client = clientService.getCurrentClient();
        Optional<Plan> plan = subscriptionService.findActivePlan(client.getId());
        boolean enabled = plan.map(Plan::isMessagingEnabled).orElse(false);
        List<MessageResponse> messages = enabled
                ? repository.findByClientIdOrderByCreatedAtAscIdAsc(client.getId()).stream().map(this::toResponse).toList()
                : List.of();
        ChatStreamHub.Seen trainer = enabled ? stream.trainerOf(client.isSandbox()) : new ChatStreamHub.Seen(false, null);
        return new MyConversationResponse(enabled, plan.map(Plan::getName).orElse(null), messages,
                trainer.online(), trainer.lastSeenAt());
    }

    @Transactional
    public MessageResponse sendMine(String content) {
        Client client = clientService.getCurrentClient();
        subscriptionService.requireFeature(client.getId(), Plan::isMessagingEnabled, NOT_INCLUDED);
        return toResponse(save(client.getId(), Role.CLIENT, content));
    }

    @Transactional
    public void markMineRead() {
        Client client = clientService.getCurrentClient();
        markRead(client.getId(), Role.CLIENT);
    }

    public long countMyUnread() {
        Client client = clientService.getCurrentClient();
        if (!subscriptionService.hasFeature(client.getId(), Plan::isMessagingEnabled)) {
            return 0;
        }
        return repository.countByClientIdAndSenderRoleAndReadAtIsNull(client.getId(), Role.TRAINER);
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    /**
     * Inbox: every client whose plan includes messaging plus any client with history.
     * Unread first, then priority-support plans, then most recent.
     */
    public List<ConversationSummary> getConversations() {
        Map<Long, Message> lastByClient = repository.findLastMessagePerClient().stream()
                .collect(Collectors.toMap(Message::getClientId, Function.identity()));
        Map<Long, Long> unreadByClient = new HashMap<>();
        for (Object[] row : repository.countUnreadGroupedByClient(Role.CLIENT)) {
            unreadByClient.put((Long) row[0], (Long) row[1]);
        }

        Map<Long, Client> clients = clientRepository.findAll().stream()
                .collect(Collectors.toMap(Client::getId, Function.identity()));
        Map<Long, ChatStreamHub.Seen> seen = stream.users(clients.values().stream().map(Client::getUserId).toList());
        ChatStreamHub.Seen never = new ChatStreamHub.Seen(false, null);

        return clients.values().stream()
                .map(c -> {
                    Optional<Plan> plan = subscriptionService.findActivePlan(c.getId());
                    boolean enabled = plan.map(Plan::isMessagingEnabled).orElse(false);
                    Message last = lastByClient.get(c.getId());
                    if (!enabled && last == null) {
                        return null;
                    }
                    ChatStreamHub.Seen presence = seen.getOrDefault(c.getUserId(), never);
                    return new ConversationSummary(
                            c.getId(), c.getFirstName() + " " + c.getLastName(), c.getPhotoBase64(),
                            plan.map(Plan::getName).orElse(null),
                            enabled,
                            plan.map(Plan::isPrioritySupport).orElse(false),
                            last != null ? last.getContent() : null,
                            last != null ? last.getSenderRole() : null,
                            last != null ? last.getCreatedAt() : null,
                            unreadByClient.getOrDefault(c.getId(), 0L),
                            presence.online(), presence.lastSeenAt());
                })
                .filter(java.util.Objects::nonNull)
                .sorted(Comparator
                        .comparing((ConversationSummary s) -> s.unreadCount() > 0 ? 0 : 1)
                        .thenComparing(s -> s.prioritySupport() ? 0 : 1)
                        .thenComparing(ConversationSummary::lastMessageAt,
                                Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    public ConversationResponse getConversation(Long clientId) {
        Client client = clientService.getEntityById(clientId);
        Optional<Plan> plan = subscriptionService.findActivePlan(clientId);
        ChatStreamHub.Seen presence = stream.user(client.getUserId());
        return new ConversationResponse(clientId, client.getFirstName() + " " + client.getLastName(),
                plan.map(Plan::isMessagingEnabled).orElse(false),
                plan.map(Plan::getName).orElse(null),
                repository.findByClientIdOrderByCreatedAtAscIdAsc(clientId).stream().map(this::toResponse).toList(),
                presence.online(), presence.lastSeenAt());
    }

    @Transactional
    public MessageResponse sendToClient(Long clientId, String content) {
        clientService.getEntityById(clientId);
        subscriptionService.requireFeature(clientId, Plan::isMessagingEnabled, NOT_INCLUDED_TRAINER);
        return toResponse(save(clientId, Role.TRAINER, content));
    }

    @Transactional
    public void markClientConversationRead(Long clientId) {
        clientService.getEntityById(clientId);   // exists and is in the trainer's space
        markRead(clientId, Role.TRAINER);
    }

    public long countTrainerUnread() {
        return repository.countBySenderRoleAndReadAtIsNull(Role.CLIENT);
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        repository.deleteByClientId(event.clientId());
    }

    // ── Both ────────────────────────────────────────────────────────────────

    /**
     * "Escribiendo…" to the other side, in real time and not stored. From the trainer it needs the
     * client (of his space); from a client, his own conversation. Ignored while the client's plan has no
     * messaging (nobody can write there).
     */
    public void typing(Long clientId, boolean typing) {
        boolean trainer = SecurityUtils.isTrainer();
        if (trainer && clientId == null) {
            throw new BusinessException("Indica la conversación");
        }
        Client client = trainer ? clientService.getEntityById(clientId) : clientService.getCurrentClient();
        if (subscriptionService.hasFeature(client.getId(), Plan::isMessagingEnabled)) {
            stream.typing(client.getId(), trainer ? Role.TRAINER : Role.CLIENT, typing);
        }
    }

    // ── internals ───────────────────────────────────────────────────────────

    /** {@code reader} reads what the other side sent; the stream tells both sides when something changed. */
    private void markRead(Long clientId, Role reader) {
        Instant now = Instant.now(clock);
        Role sender = reader == Role.CLIENT ? Role.TRAINER : Role.CLIENT;
        if (repository.markRead(clientId, sender, now) > 0) {
            events.publishEvent(new ChatEvents.MessagesRead(clientId, reader, now));
        }
    }

    private Message save(Long clientId, Role role, String content) {
        User sender = userService.getCurrentUser();
        Message saved = repository.save(Message.builder()
                .clientId(clientId)
                .senderUserId(sender.getId())
                .senderRole(role)
                .content(content.trim())
                .build());
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.MessageSent(
                clientId, role, saved.getContent()));
        events.publishEvent(new ChatEvents.MessageSaved(toResponse(saved)));
        return saved;
    }

    private MessageResponse toResponse(Message m) {
        return new MessageResponse(m.getId(), m.getClientId(), m.getSenderRole(), m.getContent(),
                m.getCreatedAt(), m.getReadAt());
    }
}
