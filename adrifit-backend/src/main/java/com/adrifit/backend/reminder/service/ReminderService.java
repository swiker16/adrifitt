package com.adrifit.backend.reminder.service;

import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.config.ClockConfig;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecureTokens;
import com.adrifit.backend.diet.domain.DietDay;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.diet.service.DietLogService;
import com.adrifit.backend.notification.dto.PushDtos.PushAction;
import com.adrifit.backend.notification.dto.PushDtos.PushMessage;
import com.adrifit.backend.notification.service.PushNotificationService;
import com.adrifit.backend.reminder.domain.ClientReminder;
import com.adrifit.backend.reminder.domain.ClientReminder.Kind;
import com.adrifit.backend.reminder.domain.ReminderDelivery;
import com.adrifit.backend.reminder.domain.ReminderDelivery.Status;
import com.adrifit.backend.reminder.dto.ReminderDtos.ReminderRequest;
import com.adrifit.backend.reminder.dto.ReminderDtos.ReminderResponse;
import com.adrifit.backend.reminder.repository.ClientReminderRepository;
import com.adrifit.backend.reminder.repository.ReminderDeliveryRepository;
import com.adrifit.backend.schedule.service.WeekPlanService;
import com.adrifit.backend.supplement.repository.ClientSupplementRepository;
import com.adrifit.backend.supplement.service.SupplementService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The client's reminders (meals, supplements, anything): its list, sending them at their hour and the
 * buttons of the notification ("Posponer 15 min", "Hecho"), which work without opening the app.
 */
@Service
@Transactional(readOnly = true)
public class ReminderService {

    private static final Logger log = LoggerFactory.getLogger(ReminderService.class);
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

    static final int MAX_PER_CLIENT = 40;
    static final Duration SNOOZE = Duration.ofMinutes(15);
    static final int MAX_SNOOZES = 6;
    /** A minute missed (restart, slow run) still rings, a bit late. */
    static final Duration CATCH_UP = Duration.ofMinutes(10);
    /** A reminder that couldn't go out in this time is dropped: a breakfast reminder at noon is no use. */
    static final Duration TOO_LATE = Duration.ofMinutes(30);
    /** The buttons of a notification work for this long. */
    static final Duration BUTTONS_VALID = Duration.ofHours(12);
    static final String SNOOZE_LABEL = "Posponer " + SNOOZE.toMinutes() + " min";

    private final ClientReminderRepository reminders;
    private final ReminderDeliveryRepository deliveries;
    private final ClientSupplementRepository supplements;
    private final SupplementService supplementService;
    private final ClientDietRepository clientDiets;
    private final WeekPlanService weekPlans;
    private final DietLogService dietLogs;
    private final PushNotificationService push;
    private final ClientService clientService;
    private final TransactionTemplate tx;
    private final Clock clock;

    public ReminderService(ClientReminderRepository reminders, ReminderDeliveryRepository deliveries,
                           ClientSupplementRepository supplements, SupplementService supplementService,
                           ClientDietRepository clientDiets, WeekPlanService weekPlans, DietLogService dietLogs,
                           PushNotificationService push, ClientService clientService,
                           PlatformTransactionManager transactionManager, Clock clock) {
        this.reminders = reminders;
        this.deliveries = deliveries;
        this.supplements = supplements;
        this.supplementService = supplementService;
        this.clientDiets = clientDiets;
        this.weekPlans = weekPlans;
        this.dietLogs = dietLogs;
        this.push = push;
        this.clientService = clientService;
        this.tx = new TransactionTemplate(transactionManager);
        this.clock = clock;
    }

    // ── The client's list ────────────────────────────────────────────────────

    public List<ReminderResponse> mine() {
        return reminders.findByClientIdOrderByRemindTimeAscIdAsc(clientService.getCurrentClientId()).stream()
                .map(ReminderService::toResponse).toList();
    }

    @Transactional
    public ReminderResponse create(ReminderRequest request) {
        Long clientId = clientService.getCurrentClientId();
        if (reminders.countByClientId(clientId) >= MAX_PER_CLIENT) {
            throw new BusinessException("Como mucho " + MAX_PER_CLIENT + " recordatorios");
        }
        ClientReminder r = ClientReminder.builder().clientId(clientId).createdAt(Instant.now(clock)).build();
        apply(r, clientId, request);
        return toResponse(reminders.save(r));
    }

    @Transactional
    public ReminderResponse update(Long id, ReminderRequest request) {
        Long clientId = clientService.getCurrentClientId();
        ClientReminder r = reminders.findByIdAndClientId(id, clientId)
                .orElseThrow(() -> new ResourceNotFoundException("Ese recordatorio ya no existe"));
        apply(r, clientId, request);
        return toResponse(reminders.save(r));
    }

    @Transactional
    public void delete(Long id) {
        reminders.findByIdAndClientId(id, clientService.getCurrentClientId()).ifPresent(reminders::delete);
    }

    private void apply(ClientReminder r, Long clientId, ReminderRequest q) {
        r.setKind(q.kind());
        r.setTitle(q.title().strip());
        r.setRemindTime(q.time());
        r.setWeekdays(q.weekdays().stream().distinct().sorted().map(String::valueOf).collect(Collectors.joining(",")));
        r.setEnabled(q.enabled() == null || q.enabled());
        r.setMealName(q.kind() == Kind.MEAL && q.mealName() != null && !q.mealName().isBlank() ? q.mealName().strip() : null);
        if (q.kind() == Kind.SUPPLEMENT) {
            if (q.supplementId() == null) {
                throw new BusinessException("Elige el suplemento");
            }
            r.setSupplementId(supplementService.mineById(clientId, q.supplementId()).getId());
        } else {
            r.setSupplementId(null);
        }
    }

    // ── Sending (every minute) ───────────────────────────────────────────────

    /**
     * Creates the deliveries due by {@code now} (that day and hour, on its weekdays) and sends the pending
     * ones (also the snoozed ones whose time came). Safe to run on two servers at once.
     *
     * @return notifications sent
     */
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    public int tick(Instant now) {
        ZonedDateTime local = now.atZone(ClockConfig.ZONE_ID);
        LocalTime to = local.toLocalTime().truncatedTo(ChronoUnit.MINUTES);
        LocalTime from = to.minus(CATCH_UP);
        String fromText = from.isAfter(to) ? "00:00" : from.format(HH_MM);   // not into yesterday
        int weekday = local.getDayOfWeek().getValue();
        for (ClientReminder r : reminders.findByEnabledTrueAndRemindTimeBetween(fromText, to.format(HH_MM))) {
            if (!r.weekdayList().contains(weekday)) {
                continue;
            }
            Instant slot = local.toLocalDate().atTime(LocalTime.parse(r.getRemindTime())).atZone(ClockConfig.ZONE_ID).toInstant();
            // Created after its hour today: it starts on the next one.
            if (slot.isAfter(now) || slot.isBefore(r.getCreatedAt().truncatedTo(ChronoUnit.MINUTES))) {
                continue;
            }
            try {
                tx.executeWithoutResult(s -> {
                    if (!deliveries.existsByReminderIdAndSlotAt(r.getId(), slot)) {
                        deliveries.saveAndFlush(ReminderDelivery.builder().reminderId(r.getId()).slotAt(slot).dueAt(slot)
                                .status(Status.PENDING).build());
                    }
                });
            } catch (DataIntegrityViolationException alreadyThere) {
                // Another server created it at the same time.
            }
        }
        int sent = 0;
        for (ReminderDelivery d : deliveries.findByStatusAndDueAtLessThanEqualOrderByDueAt(Status.PENDING, now)) {
            boolean late = d.getDueAt().isBefore(now.minus(TOO_LATE));
            String token = late ? null : SecureTokens.generate();
            Integer claimed = tx.execute(s -> deliveries.claim(d.getId(), now, token == null ? null : SecureTokens.hash(token)));
            if (claimed != null && claimed == 1 && !late) {
                try {
                    send(d, token);
                    sent++;
                } catch (RuntimeException ex) {
                    log.warn("Reminder {} not sent: {}", d.getReminderId(), ex.getMessage());
                }
            }
        }
        if (local.getHour() == 4 && local.getMinute() == 0) {
            tx.executeWithoutResult(s -> deliveries.deleteOlderThan(now.minus(Duration.ofDays(8))));
        }
        return sent;
    }

    private void send(ReminderDelivery d, String token) {
        Optional<ClientReminder> found = reminders.findById(d.getReminderId());
        if (found.isEmpty() || !found.get().isEnabled()) {
            return;
        }
        ClientReminder r = found.get();
        String base = "/api/public/reminders/" + token;
        List<PushAction> actions = new ArrayList<>();
        if (d.getSnoozes() < MAX_SNOOZES) {
            actions.add(new PushAction("snooze", SNOOZE_LABEL, base + "/snooze"));
        }
        actions.add(new PushAction("done", "Hecho", base + "/done"));
        String hour = LocalTime.ofInstant(d.getSlotAt(), ClockConfig.ZONE_ID).format(HH_MM);
        String body = switch (r.getKind()) {
            case MEAL -> "Es tu hora de " + r.getTitle().toLowerCase(java.util.Locale.ROOT) + ". Pulsa «Hecho» cuando termines.";
            case SUPPLEMENT -> supplementLine(r);
            case OTHER -> "Tu recordatorio de las " + hour + ".";
        };
        if (d.getSnoozes() > 0) {
            body = "Lo pospusiste. " + body;
        }
        String url = switch (r.getKind()) {
            case MEAL -> "/client/diet";
            case SUPPLEMENT -> "/client/supplements";
            case OTHER -> "/client/dashboard";
        };
        String icon = switch (r.getKind()) {
            case MEAL -> "🍽️ ";
            case SUPPLEMENT -> "💊 ";
            case OTHER -> "⏰ ";
        };
        push.sendToClient(r.getClientId(), new PushMessage(icon + r.getTitle() + " · " + hour, body, url, "reminder-" + r.getId()),
                actions);
    }

    private String supplementLine(ClientReminder r) {
        return supplements.findById(r.getSupplementId() != null ? r.getSupplementId() : -1L)
                .map(s -> Stream.of(s.getName(), s.getDose(), s.getTiming()).filter(x -> x != null && !x.isBlank())
                        .collect(Collectors.joining(" · ")))
                .map(line -> "Toca tu suplemento: " + line + ".")
                .orElse("Toca tu suplemento.");
    }

    // ── Buttons of the notification ──────────────────────────────────────────

    /** "Posponer 15 min": it rings again a bit later. False when the button no longer works. */
    @Transactional
    public boolean snooze(String token) {
        return sentWith(token).filter(d -> d.getSnoozes() < MAX_SNOOZES).map(d -> {
            d.setStatus(Status.PENDING);
            d.setDueAt(Instant.now(clock).plus(SNOOZE));
            d.setSnoozes(d.getSnoozes() + 1);
            d.setTokenHash(null);
            deliveries.save(d);
            return true;
        }).orElse(false);
    }

    /** "Hecho": no more of this one today; a meal is marked as eaten in "Mi dieta". */
    @Transactional
    public boolean done(String token) {
        return sentWith(token).map(d -> {
            d.setStatus(Status.DONE);
            d.setTokenHash(null);
            deliveries.save(d);
            reminders.findById(d.getReminderId()).filter(r -> r.getKind() == Kind.MEAL && r.getMealName() != null)
                    .ifPresent(r -> markMeal(r, LocalDate.ofInstant(d.getSlotAt(), ClockConfig.ZONE_ID)));
            return true;
        }).orElse(false);
    }

    private Optional<ReminderDelivery> sentWith(String token) {
        if (token == null || token.length() < 20 || token.length() > 100) {
            return Optional.empty();
        }
        Instant now = Instant.now(clock);
        return deliveries.findByTokenHash(SecureTokens.hash(token))
                .filter(d -> d.getStatus() == Status.SENT && d.getSentAt() != null && d.getSentAt().isAfter(now.minus(BUTTONS_VALID)));
    }

    /** The meal of that name in the diet day of that date (or in any day of the diet). */
    private void markMeal(ClientReminder r, LocalDate date) {
        clientDiets.findByClient_IdAndActiveTrue(r.getClientId()).ifPresent(cd -> {
            DietDay today = weekPlans.dietDayOn(r.getClientId(), cd, date);
            Stream<DietMeal> preferred = today != null ? today.getMeals().stream() : Stream.empty();
            Stream<DietMeal> any = cd.getDiet().getDays().stream().flatMap(day -> day.getMeals().stream());
            Stream.concat(preferred, any)
                    .filter(m -> m.getName() != null && m.getName().strip().equalsIgnoreCase(r.getMealName()))
                    .findFirst()
                    .ifPresent(m -> dietLogs.markMealDone(r.getClientId(), date, m.getId()));
        });
    }

    static ReminderResponse toResponse(ClientReminder r) {
        return new ReminderResponse(r.getId(), r.getKind(), r.getTitle(), r.getRemindTime(), r.weekdayList(), r.getMealName(),
                r.getSupplementId(), r.isEnabled());
    }
}
