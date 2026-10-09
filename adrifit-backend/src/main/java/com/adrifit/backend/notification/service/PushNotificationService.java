package com.adrifit.backend.notification.service;

import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.notification.domain.PushSubscription;
import com.adrifit.backend.notification.dto.PushDtos.PushAction;
import com.adrifit.backend.notification.dto.PushDtos.PushMessage;
import com.adrifit.backend.notification.dto.PushDtos.PushStatusResponse;
import com.adrifit.backend.notification.dto.PushDtos.SubscribeRequest;
import com.adrifit.backend.notification.repository.PushSubscriptionRepository;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Web Push notifications for the PWA. Subscriptions are per device; a user can have several.
 * Payloads use the Angular service worker format so a tap opens the right screen.
 */
@Service
public class PushNotificationService {

    private static final Logger log = LoggerFactory.getLogger(PushNotificationService.class);
    /** Consecutive delivery failures after which a subscription is dropped. */
    private static final int MAX_FAILURES = 5;

    private final PushSubscriptionRepository repository;
    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final WebPushSender sender;
    private final VapidKeyService vapidKeys;
    private final ObjectMapper objectMapper;
    private final boolean enabled;
    private final Clock clock;

    public PushNotificationService(PushSubscriptionRepository repository,
                                   UserRepository userRepository,
                                   ClientRepository clientRepository,
                                   WebPushSender sender,
                                   VapidKeyService vapidKeys,
                                   ObjectMapper objectMapper,
                                   @Value("${adrifit.push.enabled:true}") boolean enabled,
                                   Clock clock) {
        this.clock = clock;
        this.repository = repository;
        this.userRepository = userRepository;
        this.clientRepository = clientRepository;
        this.sender = sender;
        this.vapidKeys = vapidKeys;
        this.objectMapper = objectMapper;
        this.enabled = enabled;
    }

    public String publicKey() {
        return vapidKeys.publicKey();
    }

    // ── Subscriptions ───────────────────────────────────────────────────────

    /** Only endpoints of the browsers' push services (PushEndpoints): the server never posts anywhere else. */
    @Transactional
    public PushStatusResponse subscribe(User user, SubscribeRequest request) {
        if (!PushEndpoints.isAllowed(request.endpoint())) {
            log.warn("Push subscription refused for user {}: unknown push service {}", user.getId(),
                    PushEndpoints.host(request.endpoint()));
            throw new BusinessException("Suscripción push no válida: este navegador usa un servicio de notificaciones desconocido.");
        }
        PushSubscription sub = repository.findByEndpoint(request.endpoint()).orElseGet(PushSubscription::new);
        // The same browser may be used by another account after a logout: the device follows the last user.
        sub.setUserId(user.getId());
        sub.setEndpoint(request.endpoint());
        sub.setP256dh(request.keys().p256dh());
        sub.setAuth(request.keys().auth());
        sub.setUserAgent(truncate(request.userAgent(), 300));
        sub.setFailureCount(0);
        repository.save(sub);
        return status(user, request.endpoint());
    }

    @Transactional
    public void unsubscribe(User user, String endpoint) {
        repository.findByEndpoint(endpoint)
                .filter(s -> s.getUserId().equals(user.getId()))
                .ifPresent(repository::delete);
    }

    @Transactional(readOnly = true)
    public PushStatusResponse status(User user, String endpoint) {
        boolean thisDevice = endpoint != null && repository.findByEndpoint(endpoint)
                .map(s -> s.getUserId().equals(user.getId())).orElse(false);
        return new PushStatusResponse(enabled, thisDevice, repository.countByUserId(user.getId()));
    }

    // ── Sending ─────────────────────────────────────────────────────────────

    public void sendToClient(Long clientId, PushMessage message) {
        sendToClient(clientId, message, List.of());
    }

    /** With buttons (reminders: "Posponer", "Hecho"). @return devices it reached */
    public int sendToClient(Long clientId, PushMessage message, List<PushAction> actions) {
        return clientRepository.findById(clientId).map(c -> sendToUsers(List.of(c.getUserId()), message, actions)).orElse(0);
    }

    /** To the real trainer (website requests, questionnaires). */
    public void sendToTrainers(PushMessage message) {
        sendToUsers(userRepository.findByRoleAndSandbox(Role.TRAINER, false).stream().map(User::getId).toList(), message);
    }

    /** To the trainer(s) of a space (true = test space). */
    public void sendToTrainersInSpace(boolean sandbox, PushMessage message) {
        sendToUsers(userRepository.findByRoleAndSandbox(Role.TRAINER, sandbox).stream().map(User::getId).toList(), message);
    }

    /** To the trainer(s) of the client's space: test clients only notify the test trainer. */
    public void sendToTrainersOf(Long clientId, PushMessage message) {
        boolean sandbox = clientRepository.findById(clientId).map(com.adrifit.backend.client.domain.Client::isSandbox).orElse(false);
        sendToUsers(userRepository.findByRoleAndSandbox(Role.TRAINER, sandbox).stream().map(User::getId).toList(), message);
    }

    /** @return number of devices the message was delivered to */
    @Transactional
    public int sendToUsers(List<Long> userIds, PushMessage message) {
        return sendToUsers(userIds, message, List.of());
    }

    @Transactional
    public int sendToUsers(List<Long> userIds, PushMessage message, List<PushAction> actions) {
        if (!enabled || userIds.isEmpty()) {
            return 0;
        }
        String payload = payload(message, actions);
        int delivered = 0;
        for (PushSubscription sub : repository.findByUserIdIn(userIds)) {
            if (!PushEndpoints.isAllowed(sub.getEndpoint())) {
                // Saved before the list of push services existed: never contacted (it isn't deleted).
                log.warn("Push to subscription {} skipped: unknown push service {}", sub.getId(),
                        PushEndpoints.host(sub.getEndpoint()));
                continue;
            }
            try {
                int status = sender.send(sub.getEndpoint(), sub.getP256dh(), sub.getAuth(), payload);
                if (status >= 200 && status < 300) {
                    sub.setFailureCount(0);
                    sub.setLastSuccessAt(Instant.now(clock));
                    repository.save(sub);
                    delivered++;
                } else if (status == 404 || status == 410) {
                    // The browser revoked the subscription (uninstalled, permission removed...).
                    repository.delete(sub);
                } else {
                    registerFailure(sub, "HTTP " + status);
                }
            } catch (Exception ex) {
                registerFailure(sub, ex.getMessage());
            }
        }
        return delivered;
    }

    private void registerFailure(PushSubscription sub, String reason) {
        log.warn("Push to subscription {} failed: {}", sub.getId(), reason);
        sub.setFailureCount(sub.getFailureCount() + 1);
        if (sub.getFailureCount() >= MAX_FAILURES) {
            repository.delete(sub);
        } else {
            repository.save(sub);
        }
    }

    String payload(PushMessage message) {
        return payload(message, List.of());
    }

    /**
     * Angular service worker (ngsw) notification format: a tap opens {@code url}; each button calls its own
     * URL in the background ("sendRequest").
     */
    String payload(PushMessage message, List<PushAction> actions) {
        Map<String, Object> onClick = Map.of("operation", "navigateLastFocusedOrOpen", "url", message.url());
        Map<String, Object> onActionClick = new LinkedHashMap<>();
        onActionClick.put("default", onClick);
        for (PushAction a : actions) {
            onActionClick.put(a.action(), Map.of("operation", "sendRequest", "url", a.url()));
        }
        Map<String, Object> notification = new LinkedHashMap<>();
        notification.put("title", message.title());
        notification.put("body", message.body());
        notification.put("icon", "icons/icon-192x192.png");
        notification.put("badge", "icons/icon-96x96.png");
        notification.put("lang", "es");
        notification.put("vibrate", List.of(80, 40, 80));
        if (message.tag() != null) {
            notification.put("tag", message.tag());
            notification.put("renotify", true);
        }
        if (!actions.isEmpty()) {
            notification.put("actions", actions.stream().map(a -> Map.of("action", a.action(), "title", a.title())).toList());
        }
        notification.put("data", Map.of("url", message.url(), "onActionClick", onActionClick));
        try {
            return objectMapper.writeValueAsString(Map.of("notification", notification));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String truncate(String value, int max) {
        return value == null ? null : value.length() > max ? value.substring(0, max) : value;
    }
}
