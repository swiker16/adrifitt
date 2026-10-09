package com.adrifit.backend.plan.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.plan.dto.CreatePlanRequest;
import com.adrifit.backend.plan.dto.PlanImpactResponse;
import com.adrifit.backend.plan.dto.PlanResponse;
import com.adrifit.backend.plan.dto.PlanResponse.PlanStats;
import com.adrifit.backend.plan.dto.PlanResponse.SampleClient;
import com.adrifit.backend.plan.dto.PlanSubscriberResponse;
import com.adrifit.backend.plan.dto.UpdatePlanRequest;
import com.adrifit.backend.plan.mapper.PlanMapper;
import com.adrifit.backend.plan.repository.PlanRepository;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional(readOnly = true)
public class PlanService {

    private final com.adrifit.backend.common.space.SpaceContext space;

    /** Avatars on the plan card: up to 3 clients (two and "+N" when there are more). */
    private static final int SAMPLE_CLIENTS = 3;
    private static final int MAX_NAME = 100;

    private final PlanRepository planRepository;
    private final PlanMapper planMapper;
    private final Clock clock;

    public PlanService(PlanRepository planRepository, PlanMapper planMapper,
            com.adrifit.backend.common.space.SpaceContext space, Clock clock) {
        this.space = space;
        this.planRepository = planRepository;
        this.planMapper = planMapper;
        this.clock = clock;
    }

    @Transactional
    public PlanResponse create(CreatePlanRequest request) {
        space.requireRealTrainer();
        if (planRepository.existsByNameIgnoreCase(request.name())) {
            throw new BusinessException("Ya existe un plan con ese nombre");
        }
        Plan plan = planRepository.save(Plan.builder()
                .name(request.name())
                .description(request.description())
                .monthlyPrice(request.monthlyPrice())
                .quarterlyPrice(request.quarterlyPrice())
                .semiannualPrice(request.semiannualPrice())
                .annualPrice(request.annualPrice())
                .features(normalizeFeatures(request.features()))
                .reviewFrequencyDays(request.reviewFrequencyDays())
                .messagingEnabled(request.messagingEnabled())
                .analyticsEnabled(request.analyticsEnabled())
                .pdfExportEnabled(request.pdfExportEnabled())
                .prioritySupport(request.prioritySupport())
                .bodyMeasurements(request.bodyMeasurements())
                .active(true)
                .build());
        return respond(plan);
    }

    /** The trainer also gets each plan's clients and income (see {@link PlanStats}); nobody else does. */
    public List<PlanResponse> findAll(boolean activeOnly) {
        List<Plan> plans = activeOnly
                ? planRepository.findByActiveTrueOrderByMonthlyPriceAsc()
                : planRepository.findAllByOrderByMonthlyPriceAsc();
        return respond(plans);
    }

    public PlanResponse findById(Long id) {
        return respond(getPlanOrThrow(id));
    }

    /**
     * Copy of a plan to start a new one from it: same prices, features and settings, named
     * "Premium (copia)" ("(copia 2)"... if taken) and inactive, so no client sees it until the trainer
     * activates it.
     */
    @Transactional
    public PlanResponse duplicate(Long id) {
        space.requireRealTrainer();
        Plan source = getPlanOrThrow(id);
        Plan copy = planRepository.save(Plan.builder()
                .name(copyName(source.getName()))
                .description(source.getDescription())
                .monthlyPrice(source.getMonthlyPrice())
                .quarterlyPrice(source.getQuarterlyPrice())
                .semiannualPrice(source.getSemiannualPrice())
                .annualPrice(source.getAnnualPrice())
                .features(source.getFeatures())
                .reviewFrequencyDays(source.getReviewFrequencyDays())
                .messagingEnabled(source.isMessagingEnabled())
                .analyticsEnabled(source.isAnalyticsEnabled())
                .pdfExportEnabled(source.isPdfExportEnabled())
                .prioritySupport(source.isPrioritySupport())
                .bodyMeasurements(source.isBodyMeasurements())
                .active(false)
                .build());
        return respond(copy);
    }

    @Transactional
    public PlanResponse update(Long id, UpdatePlanRequest request) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        // Same rule as creating one (the editor shows "Ya existe un plan con ese nombre").
        if (planRepository.existsByNameIgnoreCaseAndIdNot(request.name(), id)) {
            throw new BusinessException("Ya existe un plan con ese nombre");
        }
        plan.setName(request.name());
        plan.setDescription(request.description());
        plan.setMonthlyPrice(request.monthlyPrice());
        plan.setQuarterlyPrice(request.quarterlyPrice());
        plan.setSemiannualPrice(request.semiannualPrice());
        plan.setAnnualPrice(request.annualPrice());
        plan.setFeatures(normalizeFeatures(request.features()));
        plan.setReviewFrequencyDays(request.reviewFrequencyDays());
        plan.setMessagingEnabled(request.messagingEnabled());
        plan.setAnalyticsEnabled(request.analyticsEnabled());
        plan.setPdfExportEnabled(request.pdfExportEnabled());
        plan.setPrioritySupport(request.prioritySupport());
        plan.setBodyMeasurements(request.bodyMeasurements());
        plan.setActive(request.active());
        return respond(planRepository.save(plan));
    }

    @Transactional
    public PlanResponse setActive(Long id, boolean active) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        plan.setActive(active);
        return respond(planRepository.save(plan));
    }

    @Transactional
    public void deletePermanently(Long id) {
        space.requireRealTrainer();
        Plan plan = getPlanOrThrow(id);
        if (planRepository.countActiveSubscriptionsByPlanId(id) > 0) {
            throw new BusinessException("No se puede eliminar un plan con suscripciones activas");
        }
        // Any space: the count above only sees the trainer's own, the test space's subscriptions point to it too.
        if (!planRepository.findPlanIdsWithAnySubscription(List.of(id)).isEmpty()) {
            // Past subscriptions (and their payments) reference the plan: keep it for the history.
            throw new BusinessException("Este plan tiene historial de suscripciones. Desactívalo en lugar de eliminarlo.");
        }
        planRepository.delete(plan);
    }

    public Plan getEntityById(Long id) {
        return getPlanOrThrow(id);
    }

    /**
     * Who a price change of the plan would reach at the next renewal, per billing period (every period,
     * with zeros), counting the current subscriptions (active or paused) of the trainer's space.
     */
    public List<PlanImpactResponse> impact(Long id) {
        getPlanOrThrow(id);
        Map<BillingPeriod, PlanImpactResponse> byPeriod = new EnumMap<>(BillingPeriod.class);
        for (Object[] row : planRepository.countRenewalsByPeriod(id,
                List.of(SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED))) {
            BillingPeriod period = (BillingPeriod) row[0];
            byPeriod.put(period, new PlanImpactResponse(period, asLong(row[1]), asLong(row[2]), asLong(row[3])));
        }
        return Arrays.stream(BillingPeriod.values())
                .map(p -> byPeriod.getOrDefault(p, new PlanImpactResponse(p, 0, 0, 0)))
                .toList();
    }

    /**
     * Clients with a current subscription (active or paused) to the plan in the trainer's space, for
     * "Clientes con este plan" (screen 34): period, what they pay, next renewal, whether they leave at
     * it and whether they have an overdue charge. Active ones first, then by name. Three queries for any
     * number of clients.
     */
    public List<PlanSubscriberResponse> subscribers(Long id) {
        getPlanOrThrow(id);
        List<Subscription> subs = planRepository.findSubscriptionsOfPlans(List.of(id),
                List.of(SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED));
        if (subs.isEmpty()) {
            return List.of();
        }
        Set<Long> clientIds = subs.stream().map(Subscription::getClientId).collect(Collectors.toSet());
        Map<Long, String[]> names = new HashMap<>();
        for (Object[] row : planRepository.findClientNames(clientIds)) {
            names.put(((Number) row[0]).longValue(), new String[] {(String) row[1], (String) row[2]});
        }
        Set<Long> overdue = new HashSet<>(planRepository.findClientsWithPaymentsDueBefore(clientIds,
                PaymentStatus.PENDING, LocalDate.now(clock)));
        Comparator<PlanSubscriberResponse> order = Comparator
                .comparing((PlanSubscriberResponse r) -> r.status() != SubscriptionStatus.ACTIVE)
                .thenComparing(r -> Objects.toString(r.firstName(), "").toLowerCase(Locale.ROOT))
                .thenComparing(r -> Objects.toString(r.lastName(), "").toLowerCase(Locale.ROOT))
                .thenComparing(PlanSubscriberResponse::clientId);
        return subs.stream()
                // A client of the other space can't show up (the filter), nor one whose row is gone.
                .filter(s -> names.containsKey(s.getClientId()))
                .map(s -> {
                    String[] name = names.get(s.getClientId());
                    return new PlanSubscriberResponse(s.getClientId(), name[0], name[1], s.getStatus(),
                            s.getBillingPeriod(), s.effectivePrice(), s.monthlyEquivalent(), s.getCustomPrice(),
                            s.getRenewalDate(), s.isCancelAtPeriodEnd(), s.getStartDate(),
                            overdue.contains(s.getClientId()));
                })
                .sorted(order)
                .toList();
    }

    private static long asLong(Object value) {
        return value == null ? 0 : ((Number) value).longValue();
    }

    // ── Trainer's figures ─────────────────────────────────────────────────────

    private PlanResponse respond(Plan plan) {
        return respond(List.of(plan)).get(0);
    }

    private List<PlanResponse> respond(List<Plan> plans) {
        List<PlanResponse> responses = plans.stream().map(planMapper::toResponse).toList();
        if (plans.isEmpty() || space.trainerSpace().isEmpty()) {
            return responses;
        }
        Map<Long, PlanStats> stats = statsFor(plans.stream().map(Plan::getId).toList());
        return responses.stream().map(r -> r.withStats(stats.get(r.id()))).toList();
    }

    /** Four queries for every plan at once: current subscriptions, history, any space and client names. */
    private Map<Long, PlanStats> statsFor(Collection<Long> planIds) {
        List<Subscription> current = planRepository.findSubscriptionsOfPlans(planIds,
                List.of(SubscriptionStatus.ACTIVE, SubscriptionStatus.PAUSED));
        Map<Long, Long> history = new HashMap<>();
        for (Object[] row : planRepository.countSubscriptionsByPlanIds(planIds)) {
            history.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
        }
        Set<Long> referenced = planRepository.findPlanIdsWithAnySubscription(planIds).stream()
                .map(Number::longValue).collect(Collectors.toCollection(HashSet::new));

        // Newest first: the avatars show the latest clients of the plan.
        Map<Long, List<Subscription>> activeByPlan = current.stream()
                .filter(s -> s.getStatus() == SubscriptionStatus.ACTIVE)
                .sorted(Comparator.comparing(Subscription::getStartDate).thenComparing(Subscription::getId).reversed())
                .collect(Collectors.groupingBy(s -> s.getPlan().getId()));
        Map<Long, Long> pausedByPlan = current.stream()
                .filter(s -> s.getStatus() == SubscriptionStatus.PAUSED)
                .collect(Collectors.groupingBy(s -> s.getPlan().getId(), Collectors.counting()));
        Set<Long> sampleIds = activeByPlan.values().stream()
                .flatMap(list -> list.stream().limit(SAMPLE_CLIENTS)).map(Subscription::getClientId)
                .collect(Collectors.toSet());
        Map<Long, SampleClient> clients = new HashMap<>();
        if (!sampleIds.isEmpty()) {
            for (Object[] row : planRepository.findClientNames(sampleIds)) {
                Long id = ((Number) row[0]).longValue();
                String first = (String) row[1];
                String last = (String) row[2];
                clients.put(id, new SampleClient(id, fullName(first, last), initials(first, last)));
            }
        }

        Map<Long, PlanStats> result = new HashMap<>();
        for (Long planId : planIds) {
            List<Subscription> active = activeByPlan.getOrDefault(planId, List.of());
            BigDecimal mrr = active.stream().map(Subscription::monthlyEquivalent).reduce(BigDecimal.ZERO, BigDecimal::add);
            List<SampleClient> sample = active.stream().limit(SAMPLE_CLIENTS)
                    .map(s -> clients.get(s.getClientId())).filter(Objects::nonNull)
                    .toList();
            result.put(planId, new PlanStats(active.size(), pausedByPlan.getOrDefault(planId, 0L), mrr,
                    history.getOrDefault(planId, 0L), !referenced.contains(planId), sample));
        }
        return result;
    }

    private static String fullName(String first, String last) {
        return (Objects.toString(first, "") + " " + Objects.toString(last, "")).trim();
    }

    private static String initials(String first, String last) {
        return (firstLetter(first) + firstLetter(last)).toUpperCase(Locale.ROOT);
    }

    private static String firstLetter(String s) {
        String t = s == null ? "" : s.trim();
        return t.isEmpty() ? "" : t.substring(0, t.offsetByCodePoints(0, 1));
    }

    /** "Premium (copia)", or "(copia 2)", "(copia 3)"... while the name is taken; a copy of a copy counts on. */
    private String copyName(String name) {
        String base = name.replaceFirst("\\s*\\(copia(?: \\d+)?\\)$", "").trim();
        for (int n = 1; n < 1000; n++) {
            String suffix = n == 1 ? " (copia)" : " (copia " + n + ")";
            String start = base.length() + suffix.length() > MAX_NAME
                    ? base.substring(0, MAX_NAME - suffix.length()).trim() : base;
            String candidate = start + suffix;
            if (!planRepository.existsByNameIgnoreCase(candidate)) {
                return candidate;
            }
        }
        throw new BusinessException("No se ha podido poner nombre a la copia: cambia el nombre de las copias anteriores");
    }

    private static String normalizeFeatures(String features) {
        if (features == null) {
            return null;
        }
        String cleaned = features.lines().map(String::trim).filter(l -> !l.isEmpty())
                .map(l -> l.replaceFirst("^[·•\\-*]\\s*", ""))
                .reduce((a, b) -> a + "\n" + b).orElse("");
        return cleaned.isEmpty() ? null : cleaned;
    }

    private Plan getPlanOrThrow(Long id) {
        return planRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("No se ha encontrado el plan (puede que se haya eliminado)"));
    }
}
