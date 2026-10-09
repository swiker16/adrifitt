package com.adrifit.backend.task.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.notification.event.NotificationEvents.ClientNotice;
import com.adrifit.backend.task.domain.ReviewReminder;
import com.adrifit.backend.task.dto.TaskDtos.RemindReviewsResponse;
import com.adrifit.backend.task.dto.TaskDtos.RemindedClient;
import com.adrifit.backend.task.dto.TaskDtos.ReviewScheduleItem;
import com.adrifit.backend.task.dto.TaskDtos.ReviewState;
import com.adrifit.backend.task.dto.TaskDtos.SkippedReminder;
import com.adrifit.backend.task.repository.ReviewReminderRepository;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "Recordar" in Seguimientos (mockup 22): the trainer reminds a client whose check-in hasn't arrived
 * to send it (push and, when the client has an e-mail, the REVIEW_REMINDER e-mail). One reminder per
 * client and day (date in Spain), only to clients with an active plan and no check-in waiting for
 * feedback. Everything goes through the review schedule, so only the trainer's space is reminded.
 */
@Service
@Transactional
public class ReviewReminderService {

    private static final DateTimeFormatter DAY_MONTH = DateTimeFormatter.ofPattern("dd/MM");

    private final TaskService taskService;
    private final ClientService clientService;
    private final ClientRepository clientRepository;
    private final UserRepository userRepository;
    private final ReviewReminderRepository reminders;
    private final EmailService emailService;
    private final EmailTemplates emailTemplates;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public ReviewReminderService(TaskService taskService, ClientService clientService, ClientRepository clientRepository,
                                 UserRepository userRepository, ReviewReminderRepository reminders, EmailService emailService,
                                 EmailTemplates emailTemplates, ApplicationEventPublisher events, Clock clock) {
        this.taskService = taskService;
        this.clientService = clientService;
        this.clientRepository = clientRepository;
        this.userRepository = userRepository;
        this.reminders = reminders;
        this.emailService = emailService;
        this.emailTemplates = emailTemplates;
        this.events = events;
        this.clock = clock;
    }

    /** Reminds one client now; refused (409) with the reason when it can't be reminded. */
    public RemindedClient remind(Long clientId) {
        Client client = clientService.getEntityById(clientId); // 404 in the other space
        ReviewScheduleItem item = taskService.reviewSchedule().stream()
                .filter(i -> i.clientId().equals(client.getId()))
                .findFirst()
                .orElse(null);
        String refused = reasonNotToRemind(item);
        if (refused != null) {
            throw new BusinessException(refused);
        }
        User user = client.getUserId() != null ? userRepository.findById(client.getUserId()).orElse(null) : null;
        return send(item, client, user);
    }

    /**
     * "Recordar a los N que faltan": every client whose review date has passed and who hasn't sent the
     * check-in. The ones already reminded today are left out, with the reason.
     */
    public RemindReviewsResponse remindOverdue() {
        List<ReviewScheduleItem> missing = taskService.reviewSchedule().stream()
                .filter(i -> i.state() == ReviewState.OVERDUE && i.pendingReportId() == null)
                .toList();
        Map<Long, Client> clients = missing.isEmpty() ? Map.of()
                : clientRepository.findAllById(missing.stream().map(ReviewScheduleItem::clientId).toList()).stream()
                        .collect(Collectors.toMap(Client::getId, Function.identity()));
        Set<Long> userIds = clients.values().stream().map(Client::getUserId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, User> users = userIds.isEmpty() ? Map.of() : userRepository.findAllById(userIds).stream()
                .collect(Collectors.toMap(User::getId, Function.identity()));

        List<RemindedClient> reminded = new ArrayList<>();
        List<SkippedReminder> skipped = new ArrayList<>();
        for (ReviewScheduleItem item : missing) {
            Client client = clients.get(item.clientId());
            String refused = client == null ? "No se ha encontrado el cliente (puede que se haya eliminado)" : reasonNotToRemind(item);
            if (refused != null) {
                skipped.add(new SkippedReminder(item.clientId(), item.clientName(), refused));
                continue;
            }
            reminded.add(send(item, client, client.getUserId() != null ? users.get(client.getUserId()) : null));
        }
        return new RemindReviewsResponse(reminded, skipped);
    }

    private static String reasonNotToRemind(ReviewScheduleItem item) {
        if (item == null) {
            return "Solo se puede recordar el seguimiento a clientes con un plan activo";
        }
        if (item.pendingReportId() != null) {
            return "Ya ha enviado su seguimiento: está esperando tu feedback";
        }
        if (item.remindedToday()) {
            return "Ya se lo has recordado hoy";
        }
        return null;
    }

    private RemindedClient send(ReviewScheduleItem item, Client client, User user) {
        Instant now = Instant.now(clock);
        LocalDate today = LocalDate.ofInstant(now, clock.getZone());
        boolean overdue = item.nextReviewDate().isBefore(today);
        events.publishEvent(new ClientNotice(client.getId(),
                "📸 Tu entrenador espera tu seguimiento",
                overdue
                        ? "Tu revisión tocaba el " + item.nextReviewDate().format(DAY_MONTH) + ". Envíalo cuando puedas: son un par de minutos."
                        : "Envía tus fotos y tu peso cuando puedas: son un par de minutos.",
                "/client/report", "review"));
        boolean emailed = user != null && user.getEmail() != null && !user.getEmail().isBlank();
        if (emailed) {
            emailService.sendToClient(client.getId(), EmailType.REVIEW_REMINDER, "Tu entrenador espera tu seguimiento",
                    emailTemplates.reviewNudge(client.getFirstName(), item.nextReviewDate(), overdue));
        }
        reminders.save(ReviewReminder.builder()
                .clientId(client.getId())
                .sentAt(now)
                .remindDay(today)
                .channel(emailed ? ReviewReminder.Channel.PUSH_EMAIL : ReviewReminder.Channel.PUSH)
                .build());
        return new RemindedClient(client.getId(), item.clientName(), now, emailed);
    }
}
