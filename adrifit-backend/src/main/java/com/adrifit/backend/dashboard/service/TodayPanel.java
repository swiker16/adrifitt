package com.adrifit.backend.dashboard.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.AgendaItem;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.AtRiskClient;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.EndingWorkout;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.LeadToReview;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.OverduePayment;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.UnreadConversation;
import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.VideoToReview;
import com.adrifit.backend.lead.domain.Lead;
import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.payment.domain.Payment;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.payment.repository.PaymentRepository;
import com.adrifit.backend.report.domain.WeeklyReport;
import com.adrifit.backend.report.repository.ReportAggregates;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.task.dto.TaskDtos.ReviewScheduleItem;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * The trainer's "Hoy" panel: what is waiting for him (overdue payments, unread chats, videos, routines
 * that end, website requests), the clients that may drop out and this week's agenda. Every figure
 * comes from one aggregate query for all the clients at once (TodayQueries, ReportAggregates).
 *
 * <p>Clients at risk (only clients with an active subscription):
 * <ul>
 *   <li>red (HIGH): 10 days or more without logging a session (with an active routine), or 2 check-in
 *       periods or more gone by without sending one;</li>
 *   <li>amber (MEDIUM): fewer than half the days of its routine trained in the last 2 weeks (measured
 *       from 7 days with the routine and the plan on), or an overdue payment.</li>
 * </ul>
 */
@Component
@Transactional(readOnly = true)
public class TodayPanel {

    /** Rows of each list (the counters say how many there are in all). */
    static final int LIST_LIMIT = 20;
    static final int RED_DAYS_WITHOUT_TRAINING = 10;
    static final int RED_MISSED_CHECK_INS = 2;
    private static final int TEXT_PREVIEW = 160;

    private final TodayQueries queries;
    private final ReportAggregates reports;
    private final PaymentRepository payments;
    private final Clock clock;

    public TodayPanel(TodayQueries queries, ReportAggregates reports, PaymentRepository payments, Clock clock) {
        this.queries = queries;
        this.reports = reports;
        this.payments = payments;
        this.clock = clock;
    }

    public record Parts(
            BigDecimal pendingThisMonthAmount,
            long checkInsDueThisWeek,
            long checkInsSentThisWeek,
            long endingWorkoutsCount,
            List<OverduePayment> overduePayments,
            List<UnreadConversation> unreadConversations,
            List<VideoToReview> videosToReview,
            List<EndingWorkout> endingWorkouts,
            List<LeadToReview> leadsToReview,
            List<AtRiskClient> atRiskClients,
            List<AgendaItem> weekAgenda) {
    }

    /** Photos, weight change and number of the check-ins waiting for feedback. */
    public record ReportExtras(int photoCount, BigDecimal weightChange, int checkInNumber) {
    }

    /**
     * @param clients    the trainer's clients (his space), by id
     * @param activeSubs active subscriptions
     * @param schedule   review schedule of the active clients (TaskService.reviewSchedule)
     * @param pending    pending payments
     */
    public Parts build(LocalDate today, Map<Long, Client> clients, List<Subscription> activeSubs,
                       List<ReviewScheduleItem> schedule, List<Payment> pending) {
        ZoneId zone = clock.getZone();
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        Instant weekStart = monday.atStartOfDay(zone).toInstant();
        Instant weekEnd = monday.plusDays(7).atStartOfDay(zone).toInstant();
        Map<Long, Subscription> subByClient = activeSubs.stream()
                .filter(s -> clients.containsKey(s.getClientId()))
                .collect(Collectors.toMap(Subscription::getClientId, Function.identity(), (a, b) -> a));

        YearMonth month = YearMonth.from(today);
        BigDecimal pendingThisMonth = pending.stream()
                .filter(p -> YearMonth.from(p.getDueDate()).equals(month))
                .map(Payment::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);

        // ── Check-ins sent this week (KPI) ──
        Set<Long> sentThisWeek = new HashSet<>(reports.clientsThatSentBetween(weekStart, weekEnd));
        long due = 0;
        long sent = 0;
        for (ReviewScheduleItem item : schedule) {
            boolean dueByNow = !item.nextReviewDate().isAfter(today);
            boolean didSend = sentThisWeek.contains(item.clientId()) || (dueByNow && item.pendingReportId() != null);
            if (didSend || dueByNow) {
                due++;
            }
            if (didSend) {
                sent++;
            }
        }

        // ── Overdue payments ──
        List<Payment> overdue = pending.stream()
                .filter(p -> p.getDueDate().isBefore(today) && clients.containsKey(p.getClientId()))
                .sorted(Comparator.comparing(Payment::getDueDate).thenComparing(Payment::getId))
                .toList();
        Set<Long> overdueClients = overdue.stream().map(Payment::getClientId).collect(Collectors.toSet());
        List<OverduePayment> overduePayments = overdue.stream().limit(LIST_LIMIT)
                .map(p -> {
                    Client c = clients.get(p.getClientId());
                    return new OverduePayment(p.getId(), c.getId(), c.getFirstName(), c.getLastName(), p.getConcept(),
                            p.getAmount(), p.getDueDate(), ChronoUnit.DAYS.between(p.getDueDate(), today),
                            p.getMethod() != null ? p.getMethod().name() : null, p.getTransferNotifiedAt(),
                            messaging(subByClient.get(c.getId())));
                })
                .toList();

        // ── Unread chats: the one waiting longest first ──
        List<Object[]> unreadRows = queries.unreadFromClients().stream()
                .filter(r -> clients.containsKey((Long) r[0]))
                .sorted(Comparator.comparing((Object[] r) -> (Instant) r[2]))
                .limit(LIST_LIMIT)
                .toList();
        Map<Long, String> contents = new HashMap<>();
        for (Object[] r : queries.messageContents(unreadRows.stream().map(r -> (Long) r[3]).toList())) {
            contents.put((Long) r[0], (String) r[1]);
        }
        List<UnreadConversation> unread = unreadRows.stream()
                .map(r -> {
                    Client c = clients.get((Long) r[0]);
                    return new UnreadConversation(c.getId(), c.getFirstName(), c.getLastName(), ((Number) r[1]).longValue(),
                            preview(contents.get((Long) r[3])), (Instant) r[2]);
                })
                .toList();

        // ── Technique videos to correct ──
        List<VideoToReview> videos = queries.videosToReview(LIST_LIMIT).stream()
                .filter(v -> clients.containsKey(v.getClientId()))
                .map(v -> {
                    Client c = clients.get(v.getClientId());
                    return new VideoToReview(v.getId(), c.getId(), c.getFirstName(), c.getLastName(), v.getExerciseName(),
                            preview(v.getNote()), v.getCreatedAt());
                })
                .toList();

        // ── Active routines: the ones that end, and how much each client trains ──
        Map<Long, Object[]> routineByClient = activeRoutineByClient(subByClient.keySet());
        Map<Long, Integer> routineDays = routineDays(routineByClient.values());

        List<EndingWorkout> ending = new ArrayList<>();
        for (Object[] r : routineByClient.values()) {
            Integer weeks = (Integer) r[5];
            if (weeks == null || weeks <= 0) {
                continue;
            }
            LocalDate assignedOn = LocalDate.ofInstant((Instant) r[1], zone);
            LocalDate endsOn = assignedOn.plusWeeks(weeks).minusDays(1);
            if (endsOn.isAfter(today.plusDays(7))) {
                continue;
            }
            Client c = clients.get((Long) r[0]);
            int completed = (int) Math.min(weeks, Math.max(0, ChronoUnit.DAYS.between(assignedOn, today) + 1) / 7);
            ending.add(new EndingWorkout(c.getId(), c.getFirstName(), c.getLastName(), (Long) r[2], (String) r[3],
                    weeks, completed, assignedOn, endsOn));
        }
        ending.sort(Comparator.comparing(EndingWorkout::endsOn).thenComparing(EndingWorkout::clientId));

        // ── Website requests ──
        List<Lead> leads = queries.leadsToReview(LIST_LIMIT);
        Map<Long, String> planNames = new HashMap<>();
        for (Object[] r : queries.planNames(leads.stream().map(Lead::getPreferredPlanId).filter(Objects::nonNull).distinct().toList())) {
            planNames.put((Long) r[0], (String) r[1]);
        }
        List<LeadToReview> leadRows = leads.stream()
                .map(l -> new LeadToReview(l.getId(), l.getFirstName(), l.getLastName(), l.getStatus().name(),
                        preview(l.getObjective()), l.getPreferredPlanId() != null ? planNames.get(l.getPreferredPlanId()) : null,
                        l.getStatus() == LeadStatus.QUESTIONNAIRE_COMPLETED && l.getQuestionnaireCompletedAt() != null
                                ? l.getQuestionnaireCompletedAt() : l.getCreatedAt()))
                .sorted(Comparator.comparing(LeadToReview::receivedAt))
                .toList();

        List<AtRiskClient> atRisk = assess(today, clients, subByClient, routineByClient, routineDays, overdueClients, training(today))
                .stream().filter(a -> a.level() != null).sorted(RISK_ORDER).toList();
        List<AgendaItem> agenda = agenda(today, monday, clients, activeSubs, schedule, pending);

        return new Parts(pendingThisMonth, due, sent, ending.size(), overduePayments, unread, videos,
                ending.stream().limit(LIST_LIMIT).toList(), leadRows, atRisk, agenda);
    }

    /** Extras of the check-ins waiting for feedback: two queries for all of them. */
    public Map<Long, ReportExtras> reportExtras(List<WeeklyReport> waiting) {
        if (waiting.isEmpty()) {
            return Map.of();
        }
        Set<Long> wanted = waiting.stream().map(WeeklyReport::getId).collect(Collectors.toSet());
        Map<Long, Integer> photos = new HashMap<>();
        for (Object[] r : reports.photoCounts(wanted)) {
            photos.put((Long) r[0], ((Number) r[1]).intValue());
        }
        Map<Long, BigDecimal> previousWeight = new HashMap<>();
        Map<Long, Integer> number = new HashMap<>();
        Map<Long, ReportExtras> extras = new HashMap<>();
        Set<Long> clientIds = waiting.stream().map(r -> r.getClient().getId()).collect(Collectors.toSet());
        for (Object[] r : reports.historyOf(clientIds)) {
            Long clientId = (Long) r[0];
            Long reportId = (Long) r[1];
            BigDecimal weight = (BigDecimal) r[2];
            int n = number.merge(clientId, 1, Integer::sum);
            BigDecimal previous = previousWeight.put(clientId, weight);
            if (wanted.contains(reportId)) {
                extras.put(reportId, new ReportExtras(photos.getOrDefault(reportId, 0),
                        previous != null && weight != null ? weight.subtract(previous) : null, n));
            }
        }
        return extras;
    }

    /** Red first and, within, the most days without training first. */
    static final Comparator<AtRiskClient> RISK_ORDER = Comparator
            .comparing((AtRiskClient a) -> "HIGH".equals(a.level()) ? 0 : 1)
            .thenComparing(AtRiskClient::daysWithoutTraining, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(AtRiskClient::missedCheckIns, Comparator.reverseOrder())
            .thenComparing(AtRiskClient::clientFirstName, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
            .thenComparing(AtRiskClient::clientId);

    /** Logged sessions of every client: its last day and the days trained in the last 4 weeks (up to today). */
    public record Training(Map<Long, LocalDate> lastTrained, Map<Long, Set<LocalDate>> days) {

        /** Days trained in each of the last 4 weeks (7-day blocks ending today), oldest first. */
        public List<Integer> weekly(Long clientId, LocalDate today) {
            Set<LocalDate> set = days.getOrDefault(clientId, Set.of());
            List<Integer> weekly = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                LocalDate blockStart = today.minusDays(27 - 7L * i);
                LocalDate blockEnd = blockStart.plusDays(6);
                weekly.add((int) set.stream().filter(d -> !d.isBefore(blockStart) && !d.isAfter(blockEnd)).count());
            }
            return weekly;
        }
    }

    /** Two aggregate queries for every client. */
    public Training training(LocalDate today) {
        Map<Long, LocalDate> lastTrained = new HashMap<>();
        for (Object[] r : queries.lastTrainedOnByClient()) {
            lastTrained.put((Long) r[0], (LocalDate) r[1]);
        }
        Map<Long, Set<LocalDate>> trainedDays = new HashMap<>();
        for (Object[] r : queries.trainingDaysSince(today.minusDays(27))) {
            LocalDate day = (LocalDate) r[1];
            if (!day.isAfter(today)) {
                trainedDays.computeIfAbsent((Long) r[0], k -> new HashSet<>()).add(day);
            }
        }
        return new Training(lastTrained, trainedDays);
    }

    /**
     * The newest active routine of each of those clients:
     * [clientId, assignedAt, workoutId, workoutName, daysPerWeek, durationWeeks].
     */
    public Map<Long, Object[]> activeRoutineByClient(Set<Long> clientIds) {
        Map<Long, Object[]> routineByClient = new HashMap<>();
        for (Object[] r : queries.activeRoutines()) {
            Long clientId = (Long) r[0];
            if (clientIds.contains(clientId)) {
                routineByClient.merge(clientId, r, (a, b) -> ((Instant) a[1]).isAfter((Instant) b[1]) ? a : b);
            }
        }
        return routineByClient;
    }

    /**
     * Risk of every client with an active subscription, with the figures behind it (the same rules as the
     * "Hoy" panel); level null for the ones that are fine. For the client list (mockup 20).
     *
     * @param routineByClient {@link #activeRoutineByClient}
     */
    public Map<Long, AtRiskClient> assessAll(LocalDate today, Map<Long, Client> clients, List<Subscription> activeSubs,
                                             Map<Long, Object[]> routineByClient, Set<Long> overdueClients, Training training) {
        Map<Long, Subscription> subByClient = activeSubs.stream()
                .filter(s -> clients.containsKey(s.getClientId()))
                .collect(Collectors.toMap(Subscription::getClientId, Function.identity(), (a, b) -> a));
        Map<Long, Object[]> routines = new HashMap<>(routineByClient);
        routines.keySet().retainAll(subByClient.keySet());
        return assess(today, clients, subByClient, routines, routineDays(routines.values()), overdueClients, training).stream()
                .collect(Collectors.toMap(AtRiskClient::clientId, Function.identity()));
    }

    // ── internals ───────────────────────────────────────────────────────────

    private List<AtRiskClient> assess(LocalDate today, Map<Long, Client> clients, Map<Long, Subscription> subByClient,
                                      Map<Long, Object[]> routineByClient, Map<Long, Integer> routineDays, Set<Long> overdueClients,
                                      Training training) {
        ZoneId zone = clock.getZone();
        Map<Long, LocalDate> lastTrained = training.lastTrained();
        Map<Long, Set<LocalDate>> trainedDays = training.days();
        Map<Long, LocalDate> lastSent = new HashMap<>();
        for (Object[] r : reports.lastSentAtByClient()) {
            lastSent.put((Long) r[0], LocalDate.ofInstant((Instant) r[1], zone));
        }

        List<AtRiskClient> result = new ArrayList<>();
        for (Subscription sub : subByClient.values()) {
            Long id = sub.getClientId();
            Client c = clients.get(id);
            LocalDate start = sub.getStartDate();
            Set<LocalDate> days = trainedDays.getOrDefault(id, Set.of());

            Integer daysWithout = null;
            Integer trained = null;
            Integer window = null;
            Integer perWeek = null;
            Object[] routine = routineByClient.get(id);
            LocalDate last = lastTrained.get(id);
            if (routine != null) {
                LocalDate assignedOn = LocalDate.ofInstant((Instant) routine[1], zone);
                LocalDate since = last != null ? last : later(assignedOn, start);
                daysWithout = (int) Math.max(0, ChronoUnit.DAYS.between(since, today));
                perWeek = routineDays.get((Long) routine[2]);
                LocalDate windowStart = later(today.minusDays(13), later(start, assignedOn));
                int w = (int) ChronoUnit.DAYS.between(windowStart, today) + 1;
                if (perWeek != null && perWeek > 0 && w >= 7) {
                    window = w;
                    trained = (int) days.stream().filter(d -> !d.isBefore(windowStart)).count();
                }
            }

            int missed = 0;
            Integer frequency = sub.getPlan().getReviewFrequencyDays();
            if (frequency != null && frequency > 0) {
                LocalDate sentOn = lastSent.get(id);
                LocalDate reference = sentOn != null ? later(sentOn, start) : start;
                long elapsed = ChronoUnit.DAYS.between(reference, today);
                // The period of a check-in ends the day after it was due (today's one still counts as on time).
                missed = (int) (Math.max(0, elapsed - 1) / frequency);
            }

            boolean red = (daysWithout != null && daysWithout >= RED_DAYS_WITHOUT_TRAINING) || missed >= RED_MISSED_CHECK_INS;
            boolean lowTraining = trained != null && trained * 14 < perWeek * window;
            boolean owes = overdueClients.contains(id);
            String level = red ? "HIGH" : lowTraining || owes ? "MEDIUM" : null;
            result.add(new AtRiskClient(id, c.getFirstName(), c.getLastName(), level, daysWithout, last,
                    missed, trained, window, perWeek, owes, training.weekly(id, today), messaging(sub)));
        }
        return result;
    }

    /** Days of each routine: its daysPerWeek, or the different days of its exercises for routines saved without it. */
    private Map<Long, Integer> routineDays(java.util.Collection<Object[]> routines) {
        Map<Long, Integer> days = new HashMap<>();
        List<Long> unknown = new ArrayList<>();
        for (Object[] r : routines) {
            Integer perWeek = (Integer) r[4];
            if (perWeek != null && perWeek > 0) {
                days.put((Long) r[2], perWeek);
            } else {
                unknown.add((Long) r[2]);
            }
        }
        Map<Long, Set<Integer>> found = new HashMap<>();
        for (Object[] r : queries.routineDays(unknown.stream().distinct().toList())) {
            // Exercises without a day are day 1 (as the routine screens show them).
            found.computeIfAbsent((Long) r[0], k -> new HashSet<>()).add(r[1] != null ? (Integer) r[1] : 1);
        }
        found.forEach((workoutId, set) -> days.put(workoutId, Math.min(7, set.size())));
        return days;
    }

    /**
     * Reviews and payments of the current month and of this week (it may start or end in another month):
     * the panel shows them in a month calendar.
     */
    private List<AgendaItem> agenda(LocalDate today, LocalDate monday, Map<Long, Client> clients, List<Subscription> activeSubs,
                                    List<ReviewScheduleItem> schedule, List<Payment> pending) {
        ZoneId zone = clock.getZone();
        LocalDate first = today.withDayOfMonth(1);
        LocalDate from = monday.isBefore(first) ? monday : first;
        LocalDate lastOfMonth = today.withDayOfMonth(today.lengthOfMonth());
        LocalDate sunday = monday.plusDays(6).isAfter(lastOfMonth) ? monday.plusDays(6) : lastOfMonth;
        Instant weekStart = from.atStartOfDay(zone).toInstant();
        Instant tomorrow = today.plusDays(1).atStartOfDay(zone).toInstant();
        List<AgendaItem> items = new ArrayList<>();

        // Done from the start of the range to today.
        for (Object[] r : reports.reviewedBetween(weekStart, tomorrow)) {
            Client c = clients.get((Long) r[0]);
            if (c != null) {
                items.add(new AgendaItem(LocalDate.ofInstant((Instant) r[1], zone), "REVIEW_DONE", c.getId(),
                        c.getFirstName(), c.getLastName(), null));
            }
        }
        for (Payment p : payments.findByStatusAndPaidAtBetween(PaymentStatus.PAID, weekStart, tomorrow)) {
            Client c = clients.get(p.getClientId());
            if (c != null && p.getPaidAt() != null) {
                items.add(new AgendaItem(LocalDate.ofInstant(p.getPaidAt(), zone), "PAYMENT_DONE", c.getId(),
                        c.getFirstName(), c.getLastName(), p.getAmount()));
            }
        }

        // Due from today to the end of the range (the overdue ones are in the pending list, not here).
        for (ReviewScheduleItem item : schedule) {
            LocalDate date = item.nextReviewDate();
            Client c = clients.get(item.clientId());
            if (c != null && !date.isBefore(today) && !date.isAfter(sunday)) {
                items.add(new AgendaItem(date, "REVIEW", c.getId(), c.getFirstName(), c.getLastName(), null));
            }
        }
        Set<String> charged = new HashSet<>();
        for (Payment p : pending) {
            Client c = clients.get(p.getClientId());
            if (c != null && !p.getDueDate().isBefore(today) && !p.getDueDate().isAfter(sunday)) {
                items.add(new AgendaItem(p.getDueDate(), "PAYMENT", c.getId(), c.getFirstName(), c.getLastName(), p.getAmount()));
                charged.add(p.getSubscriptionId() + "@" + p.getDueDate());
            }
        }
        // Renewals not charged yet (the daily job creates their payment on the day).
        for (Subscription s : activeSubs) {
            Client c = clients.get(s.getClientId());
            LocalDate date = s.getRenewalDate();
            if (c != null && !s.isCancelAtPeriodEnd() && date != null && !date.isBefore(today) && !date.isAfter(sunday)
                    && !charged.contains(s.getId() + "@" + date)) {
                items.add(new AgendaItem(date, "PAYMENT", c.getId(), c.getFirstName(), c.getLastName(), s.effectivePrice()));
            }
        }
        items.sort(Comparator.comparing(AgendaItem::date).thenComparing(AgendaItem::type).thenComparing(AgendaItem::clientId));
        return items;
    }

    private static boolean messaging(Subscription s) {
        return s != null && s.getPlan() != null && s.getPlan().isMessagingEnabled();
    }

    private static LocalDate later(LocalDate a, LocalDate b) {
        return a.isAfter(b) ? a : b;
    }

    private static String preview(String text) {
        if (text == null) {
            return null;
        }
        String flat = text.strip().replaceAll("\\s+", " ");
        return flat.length() <= TEXT_PREVIEW ? flat : flat.substring(0, TEXT_PREVIEW - 1).stripTrailing() + "…";
    }
}
