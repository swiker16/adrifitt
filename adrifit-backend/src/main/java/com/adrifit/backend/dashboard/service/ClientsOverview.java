package com.adrifit.backend.dashboard.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.dashboard.dto.ClientOverviewItem;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.AtRiskClient;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import com.adrifit.backend.task.dto.TaskDtos.ReviewScheduleItem;
import com.adrifit.backend.task.service.TaskService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The trainer's client list (mockup 20): one row per client with its plan, payments, training of the last
 * 4 weeks, routine, next review, adherence and risk. A fixed number of aggregate queries for all the
 * clients (never one per client); all JPQL, so the trainer's space filter applies, and every row is also
 * limited to the clients of his space.
 */
@Service
@Transactional(readOnly = true)
public class ClientsOverview {

    @PersistenceContext
    private EntityManager em;

    private final ClientRepository clientRepository;
    private final TodayPanel todayPanel;
    private final TaskService taskService;
    private final Clock clock;

    public ClientsOverview(ClientRepository clientRepository, TodayPanel todayPanel, TaskService taskService, Clock clock) {
        this.clientRepository = clientRepository;
        this.todayPanel = todayPanel;
        this.taskService = taskService;
        this.clock = clock;
    }

    public List<ClientOverviewItem> overview() {
        LocalDate today = LocalDate.now(clock);
        ZoneId zone = clock.getZone();
        Map<Long, Client> clients = clientRepository.findAll().stream()
                .collect(Collectors.toMap(Client::getId, Function.identity()));
        if (clients.isEmpty()) {
            return List.of();
        }

        Map<Long, Subscription> current = new HashMap<>();
        for (Subscription s : em.createQuery("SELECT s FROM Subscription s JOIN FETCH s.plan WHERE s.active = true",
                Subscription.class).getResultList()) {
            if (clients.containsKey(s.getClientId())) {
                current.merge(s.getClientId(), s, (a, b) -> a.getStartDate().isAfter(b.getStartDate()) ? a : b);
            }
        }
        List<Subscription> activeSubs = current.values().stream()
                .filter(s -> s.getStatus() == SubscriptionStatus.ACTIVE).toList();

        Map<Long, LocalDate> firstStart = pairs("SELECT s.clientId, MIN(s.startDate) FROM Subscription s GROUP BY s.clientId");
        Map<Long, LocalDate> overdueSince = new HashMap<>();
        for (Object[] r : em.createQuery("SELECT p.clientId, MIN(p.dueDate) FROM Payment p "
                        + "WHERE p.status = :pending AND p.dueDate < :today GROUP BY p.clientId", Object[].class)
                .setParameter("pending", PaymentStatus.PENDING).setParameter("today", today).getResultList()) {
            overdueSince.put((Long) r[0], (LocalDate) r[1]);
        }
        Map<Long, List<LocalDate>> reportDays = new HashMap<>();
        for (Object[] r : em.createQuery("SELECT r.client.id, r.createdAt FROM WeeklyReport r", Object[].class).getResultList()) {
            reportDays.computeIfAbsent((Long) r[0], k -> new ArrayList<>()).add(LocalDate.ofInstant((Instant) r[1], zone));
        }
        // [clientId, activation link pending, temporary password not changed] of the accounts not used yet.
        Map<Long, Object[]> pendingAccounts = new HashMap<>();
        for (Object[] r : em.createQuery("SELECT c.id, CASE WHEN u.activationTokenHash IS NULL THEN false ELSE true END, "
                + "u.mustChangePassword FROM Client c, User u WHERE u.id = c.userId "
                + "AND (u.activationTokenHash IS NOT NULL OR u.mustChangePassword = true)", Object[].class).getResultList()) {
            pendingAccounts.put((Long) r[0], r);
        }
        Map<Long, LocalDate> lastRoutineEnded = pairs(
                "SELECT cw.clientId, MAX(cw.endDate) FROM ClientWorkout cw WHERE cw.active = false GROUP BY cw.clientId");
        Map<Long, ReviewScheduleItem> schedule = taskService.reviewSchedule().stream()
                .collect(Collectors.toMap(ReviewScheduleItem::clientId, Function.identity(), (a, b) -> a));

        TodayPanel.Training training = todayPanel.training(today);
        Map<Long, Object[]> routines = todayPanel.activeRoutineByClient(clients.keySet());
        Map<Long, AtRiskClient> assessed = todayPanel.assessAll(today, clients, activeSubs, routines, overdueSince.keySet(), training);

        List<ClientOverviewItem> rows = new ArrayList<>();
        for (Client c : clients.values()) {
            Long id = c.getId();
            Subscription sub = current.get(id);
            AtRiskClient risk = assessed.get(id);
            List<LocalDate> reports = reportDays.getOrDefault(id, List.of());
            LocalDate lastTrained = training.lastTrained().get(id);

            Object[] account = pendingAccounts.get(id);
            // A temporary password the trainer reset doesn't make an account that is already in use "not activated".
            boolean activated = account == null || (!(Boolean) account[1] && (!reports.isEmpty() || lastTrained != null));

            Object[] routine = routines.get(id);
            String routineName = null;
            LocalDate endsOn = null;
            boolean withoutRoutine;
            LocalDate withoutSince;
            if (routine != null) {
                routineName = (String) routine[3];
                Integer weeks = (Integer) routine[5];
                if (weeks != null && weeks > 0) {
                    endsOn = LocalDate.ofInstant((Instant) routine[1], zone).plusWeeks(weeks).minusDays(1);
                }
                withoutRoutine = endsOn != null && endsOn.isBefore(today);
                withoutSince = withoutRoutine ? endsOn.plusDays(1) : null;
            } else {
                withoutRoutine = true;
                withoutSince = lastRoutineEnded.get(id);
            }

            Integer frequency = sub != null ? sub.getPlan().getReviewFrequencyDays() : null;
            LocalDate start = firstStart.getOrDefault(id, LocalDate.ofInstant(c.getCreatedAt(), zone));
            int[] adherence = adherence(reports, start, frequency != null && frequency > 0 ? frequency : 7, today);

            ReviewScheduleItem review = schedule.get(id);
            rows.add(new ClientOverviewItem(id,
                    sub != null ? sub.getStatus().name() : null,
                    sub != null ? sub.getPlan().getName() : null,
                    sub != null ? sub.getBillingPeriod().name() : null,
                    sub != null ? sub.effectivePrice() : null,
                    sub != null && sub.getPlan().isMessagingEnabled(),
                    overdueSince.get(id),
                    activated,
                    lastTrained,
                    training.weekly(id, today),
                    risk != null ? risk.routineDaysPerWeek() : null,
                    routineName,
                    endsOn,
                    withoutRoutine,
                    withoutSince,
                    risk != null && risk.level() != null ? risk : null,
                    review != null ? review.nextReviewDate() : null,
                    review != null ? review.state().name() : null,
                    review != null ? review.frequencyDays() : null,
                    review != null ? review.pendingReportAt() : null,
                    reports.size(),
                    adherence != null ? adherence[0] : null,
                    adherence != null ? adherence[1] : null,
                    adherence != null ? adherence[2] : null));
        }
        rows.sort(Comparator.comparing(ClientOverviewItem::clientId));
        return rows;
    }

    /**
     * Share of check-in periods with at least one check-in since {@code start}: periods of {@code frequency}
     * days; the current one counts only when its check-in has been sent (it is not late yet). Same rule as
     * the client's file (adherence() in client-file.utils.ts). Returns [pct, done, total] or null when no
     * period is due yet.
     */
    static int[] adherence(List<LocalDate> reportDays, LocalDate start, int frequency, LocalDate today) {
        long elapsed = ChronoUnit.DAYS.between(start, today);
        if (elapsed < 0) {
            return null;
        }
        long periods = elapsed / frequency + 1;
        Set<Long> withReport = new HashSet<>();
        for (LocalDate d : reportDays) {
            long k = Math.floorDiv(ChronoUnit.DAYS.between(start, d), frequency);
            if (k >= 0 && k < periods) {
                withReport.add(k);
            }
        }
        long total = withReport.contains(periods - 1) ? periods : periods - 1;
        if (total <= 0) {
            return null;
        }
        int done = withReport.size();
        return new int[] {(int) Math.round(done * 100.0 / total), done, (int) total};
    }

    private Map<Long, LocalDate> pairs(String jpql) {
        Map<Long, LocalDate> map = new HashMap<>();
        for (Object[] r : em.createQuery(jpql, Object[].class).getResultList()) {
            if (r[1] != null) {
                map.put((Long) r[0], (LocalDate) r[1]);
            }
        }
        return map;
    }
}
