package com.adrifit.backend.message.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.message.dto.MessageDtos.ClientContextResponse;
import com.adrifit.backend.message.dto.MessageDtos.LastReportSummary;
import com.adrifit.backend.report.domain.WeeklyReport;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.task.dto.TaskDtos.ReviewScheduleItem;
import com.adrifit.backend.task.service.TaskService;
import com.adrifit.backend.workout.domain.ClientWorkout;
import com.adrifit.backend.workout.repository.ClientWorkoutRepository;
import com.adrifit.backend.workoutlog.domain.WorkoutLog;
import jakarta.persistence.EntityManager;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Side panel of the trainer's chat (spec 21): plan, last workout, adherence, next review, latest
 * check-in, current routine and diet and the private note of one client, in a single request with a
 * fixed number of small queries (no list of check-ins or workouts is loaded).
 */
@Service
@Transactional(readOnly = true)
public class ClientChatContextService {

    /** Weeks the adherence looks back, the current one included. */
    static final int ADHERENCE_WEEKS = 8;

    private final ClientService clientService;
    private final SubscriptionService subscriptionService;
    private final TaskService taskService;
    private final ClientWorkoutRepository clientWorkouts;
    private final ClientDietRepository clientDiets;
    private final EntityManager em;
    private final Clock clock;

    public ClientChatContextService(ClientService clientService,
                                    SubscriptionService subscriptionService,
                                    TaskService taskService,
                                    ClientWorkoutRepository clientWorkouts,
                                    ClientDietRepository clientDiets,
                                    EntityManager em,
                                    Clock clock) {
        this.clientService = clientService;
        this.subscriptionService = subscriptionService;
        this.taskService = taskService;
        this.clientWorkouts = clientWorkouts;
        this.clientDiets = clientDiets;
        this.em = em;
        this.clock = clock;
    }

    public ClientContextResponse contextOf(Long clientId) {
        // 404 for a client of the other space (test / real), like the rest of the chat.
        Client client = clientService.getEntityById(clientId);
        ZoneId zone = clock.getZone();
        LocalDate today = LocalDate.now(clock);

        Optional<Subscription> subscription = subscriptionService.findCurrent(clientId);
        Optional<ReviewScheduleItem> review = taskService.reviewScheduleOf(client);
        Optional<WorkoutLog> lastWorkout = em.createQuery(
                        "SELECT l FROM WorkoutLog l WHERE l.clientId = :id ORDER BY l.performedOn DESC, l.id DESC",
                        WorkoutLog.class)
                .setParameter("id", clientId)
                .setMaxResults(1)
                .getResultStream().findFirst();
        List<WeeklyReport> latest = em.createQuery(
                        "SELECT r FROM WeeklyReport r WHERE r.client.id = :id ORDER BY r.createdAt DESC, r.id DESC",
                        WeeklyReport.class)
                .setParameter("id", clientId)
                .setMaxResults(2)
                .getResultList();

        // Adherence: weeks (Monday to Sunday) with at least one check-in, from the week he joined (or of
        // his first check-in, for history brought from before) and at most the last 8.
        LocalDate thisMonday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDate windowMonday = thisMonday.minusWeeks(ADHERENCE_WEEKS - 1L);
        List<LocalDate> reportDays = em.createQuery(
                        "SELECT r.createdAt FROM WeeklyReport r WHERE r.client.id = :id AND r.createdAt >= :from",
                        Instant.class)
                .setParameter("id", clientId)
                .setParameter("from", windowMonday.atStartOfDay(zone).toInstant())
                .getResultList().stream()
                .map(at -> LocalDate.ofInstant(at, zone))
                .toList();
        LocalDate start = client.getCreatedAt() != null ? LocalDate.ofInstant(client.getCreatedAt(), zone) : windowMonday;
        for (LocalDate day : reportDays) {
            if (day.isBefore(start)) {
                start = day;
            }
        }
        LocalDate firstMonday = start.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        if (firstMonday.isBefore(windowMonday)) {
            firstMonday = windowMonday;
        } else if (firstMonday.isAfter(thisMonday)) {
            firstMonday = thisMonday;
        }
        Set<Long> weeksWithReport = new HashSet<>();
        for (LocalDate day : reportDays) {
            long week = ChronoUnit.WEEKS.between(firstMonday, day);
            if (week >= 0) {
                weeksWithReport.add(week);
            }
        }
        long currentWeek = ChronoUnit.WEEKS.between(firstMonday, thisMonday);
        int weeks = (int) currentWeek + (weeksWithReport.contains(currentWeek) ? 1 : 0);
        int reported = (int) weeksWithReport.stream().filter(w -> w <= currentWeek).count();
        Integer adherence = weeks > 0 ? Math.round(reported * 100f / weeks) : null;

        LastReportSummary lastReport = null;
        if (!latest.isEmpty()) {
            WeeklyReport r = latest.get(0);
            java.math.BigDecimal change = latest.size() > 1 && r.getWeight() != null && latest.get(1).getWeight() != null
                    ? r.getWeight().subtract(latest.get(1).getWeight())
                    : null;
            lastReport = new LastReportSummary(r.getId(), r.getCreatedAt(), r.getWeight(), change,
                    r.getComments(), r.getStatus());
        }

        Optional<ClientWorkout> workout = clientWorkouts.findByClientIdAndActiveTrue(clientId);
        Optional<ClientDiet> diet = clientDiets.findByClient_IdAndActiveTrue(clientId);

        return new ClientContextResponse(
                clientId,
                subscription.map(s -> s.getPlan().getName()).orElse(null),
                subscription.map(Subscription::effectivePrice).orElse(null),
                subscription.map(Subscription::getBillingPeriod).orElse(null),
                subscription.map(Subscription::getStatus).orElse(null),
                lastWorkout.map(WorkoutLog::getPerformedOn).orElse(null),
                lastWorkout.map(l -> l.getDayName() != null && !l.getDayName().isBlank() ? l.getDayName() : l.getWorkoutName())
                        .orElse(null),
                adherence,
                weeks,
                reported,
                review.map(ReviewScheduleItem::nextReviewDate).orElse(null),
                review.map(ReviewScheduleItem::state).orElse(null),
                lastReport,
                workout.map(w -> w.getWorkout().getId()).orElse(null),
                workout.map(w -> w.getWorkout().getName()).orElse(null),
                diet.map(d -> d.getDiet().getId()).orElse(null),
                diet.map(d -> d.getDiet().getName()).orElse(null),
                client.getNotes());
    }
}
