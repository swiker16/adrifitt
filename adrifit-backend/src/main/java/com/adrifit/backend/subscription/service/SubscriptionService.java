package com.adrifit.backend.subscription.service;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.event.ClientDeletedEvent;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.FeatureNotAvailableException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.plan.service.PlanService;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import com.adrifit.backend.subscription.dto.AssignPlanRequest;
import com.adrifit.backend.subscription.dto.UpdatePricingRequest;
import com.adrifit.backend.subscription.dto.SubscriptionResponse;
import com.adrifit.backend.subscription.event.SubscriptionChargeEvent;
import com.adrifit.backend.subscription.event.SubscriptionClosedEvent;
import com.adrifit.backend.subscription.mapper.SubscriptionMapper;
import com.adrifit.backend.subscription.repository.SubscriptionRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Optional;
import java.util.function.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Subscriptions are billed every month, quarter, half-year or year: a new period starts on
 * {@code renewalDate} (counted from {@code billingAnchorDate}, see {@link BillingCalendar}), and each
 * period generates a charge (see payment module). Only one subscription per client is "current"
 * ({@code active=true}); the rest are history.
 */
@Service
@Transactional(readOnly = true)
public class SubscriptionService {

    private static final Logger log = LoggerFactory.getLogger(SubscriptionService.class);
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    /** Safety limit when catching up renewals after a long downtime. */
    private static final int MAX_RENEWALS_PER_RUN = 12;

    private final SubscriptionRepository subscriptionRepository;
    private final SubscriptionMapper subscriptionMapper;
    private final ClientService clientService;
    private final PlanService planService;
    private final ApplicationEventPublisher events;
    private final EmailService emailService;
    private final EmailTemplates emailTemplates;
    private final Clock clock;
    /** Renewals: one transaction per subscription, whatever the caller does. */
    private final TransactionTemplate renewalTransaction;
    private final TransactionTemplate readTransaction;

    public SubscriptionService(SubscriptionRepository subscriptionRepository,
                               SubscriptionMapper subscriptionMapper,
                               ClientService clientService,
                               PlanService planService,
                               ApplicationEventPublisher events,
                               EmailService emailService,
                               EmailTemplates emailTemplates,
                               Clock clock,
                               PlatformTransactionManager transactionManager) {
        this.clock = clock;
        this.renewalTransaction = new TransactionTemplate(transactionManager);
        this.renewalTransaction.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        this.readTransaction = new TransactionTemplate(transactionManager);
        this.readTransaction.setReadOnly(true);
        this.subscriptionRepository = subscriptionRepository;
        this.subscriptionMapper = subscriptionMapper;
        this.clientService = clientService;
        this.planService = planService;
        this.events = events;
        this.emailService = emailService;
        this.emailTemplates = emailTemplates;
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    /**
     * Assigns a new plan to a client. Closes the current subscription and creates a fresh one
     * (starting today) that generates its first charge.
     */
    @Transactional
    public SubscriptionResponse assignPlan(Long clientId, AssignPlanRequest request) {
        Client client = clientService.getEntityById(clientId);
        Plan plan = planService.getEntityById(request.planId());
        if (!plan.isActive()) {
            throw new BusinessException("No se puede asignar un plan inactivo");
        }
        BillingPeriod period = request.billingPeriod() != null ? request.billingPeriod() : BillingPeriod.MONTHLY;
        return subscriptionMapper.toResponse(startNewSubscription(client, plan, period,
                request.customPrice(), blankToNull(request.customPriceNote())));
    }

    /**
     * Plan of a client brought in by an import (Clientes › Importar): he already pays the trainer, so the
     * subscription starts without a charge and the first one falls on {@code firstCharge} (default: one
     * period from today), renewing from that date on as any other.
     */
    @Transactional
    public SubscriptionResponse importPlan(Long clientId, AssignPlanRequest request, LocalDate firstCharge) {
        Client client = clientService.getEntityById(clientId);
        Plan plan = planService.getEntityById(request.planId());
        if (!plan.isActive()) {
            throw new BusinessException("No se puede asignar un plan inactivo");
        }
        BillingPeriod period = request.billingPeriod() != null ? request.billingPeriod() : BillingPeriod.MONTHLY;
        if (request.customPrice() == null && plan.priceFor(period) == null) {
            throw new BusinessException("El plan " + plan.getName() + " no tiene modalidad " + period.label());
        }
        LocalDate today = LocalDate.now(clock);
        LocalDate renewal = firstCharge != null && !firstCharge.isBefore(today) ? firstCharge : BillingCalendar.periodStart(today, period, 1);
        Subscription subscription = subscriptionRepository.save(Subscription.builder()
                .clientId(client.getId())
                .plan(plan)
                .startDate(today)
                .billingAnchorDate(renewal)
                .renewalDate(renewal)
                .billingPeriod(period)
                .customPrice(request.customPrice())
                .customPriceNote(blankToNull(request.customPriceNote()))
                .status(SubscriptionStatus.ACTIVE)
                .active(true)
                .build());
        return subscriptionMapper.toResponse(subscription);
    }

    /**
     * Special conditions for the client's current subscription. Also updates the charges of that
     * subscription that are still unpaid; paid ones keep their amount.
     */
    @Transactional
    public SubscriptionResponse updatePricing(Long clientId, UpdatePricingRequest request) {
        clientService.getEntityById(clientId);
        Subscription current = getActiveOrThrow(clientId);
        current.setCustomPrice(request.customPrice());
        current.setCustomPriceNote(request.customPrice() != null ? blankToNull(request.customPriceNote()) : null);
        Subscription saved = subscriptionRepository.save(current);
        events.publishEvent(new com.adrifit.backend.subscription.event.SubscriptionPriceChangedEvent(
                saved.getId(), saved.effectivePrice()));
        return subscriptionMapper.toResponse(saved);
    }

    @Transactional
    public SubscriptionResponse updateStatus(Long clientId, SubscriptionStatus status) {
        clientService.getEntityById(clientId);
        Subscription current = getActiveOrThrow(clientId);
        LocalDate today = LocalDate.now(clock);
        switch (status) {
            case ACTIVE -> {
                current.setStatus(SubscriptionStatus.ACTIVE);
                current.setCancelAtPeriodEnd(false);
                current.setCancelledAt(null);
                if (current.getRenewalDate().isBefore(today)) {
                    // Reactivated after its renewal date: a new period starts today and the next ones
                    // are counted from today.
                    current.setRenewalDate(today);
                    current.setBillingAnchorDate(today);
                }
            }
            case PAUSED -> current.setStatus(SubscriptionStatus.PAUSED);
            case CANCELLED -> close(current, today);
        }
        return subscriptionMapper.toResponse(subscriptionRepository.save(current));
    }

    // ── Client self-service ─────────────────────────────────────────────────

    public SubscriptionResponse getMySubscription() {
        return subscriptionMapper.toResponse(getActiveOrThrow(clientService.getCurrentClientId()));
    }

    public List<SubscriptionResponse> getMyHistory() {
        return subscriptionRepository.findByClientIdOrderByStartDateDesc(clientService.getCurrentClientId())
                .stream().map(subscriptionMapper::toResponse).toList();
    }

    /**
     * The client switches to another plan (or subscribes again after a cancellation). The new plan
     * starts today and is charged immediately; unpaid charges of the old subscription are voided.
     */
    @Transactional
    public SubscriptionResponse changeMyPlan(Long planId, BillingPeriod requestedPeriod) {
        Client client = clientService.getCurrentClient();
        Plan plan = planService.getEntityById(planId);
        if (!plan.isActive()) {
            throw new BusinessException("Ese plan ya no está disponible");
        }
        BillingPeriod period = requestedPeriod != null ? requestedPeriod : BillingPeriod.MONTHLY;
        Optional<Subscription> current = subscriptionRepository.findByClientIdAndActiveTrue(client.getId());
        if (current.isPresent()) {
            Subscription sub = current.get();
            if (sub.getStatus() == SubscriptionStatus.PAUSED) {
                throw new BusinessException("Tu suscripción está pausada. Habla con tu entrenador para reactivarla.");
            }
            if (sub.getPlan().getId().equals(plan.getId()) && sub.getBillingPeriod() == period) {
                if (sub.isCancelAtPeriodEnd()) {
                    return resumeMySubscription();
                }
                throw new BusinessException("Ya tienes contratado ese plan con esa modalidad de pago");
            }
        }
        // Special conditions are agreed with the trainer for a given plan: a self-service change drops them.
        Subscription created = startNewSubscription(client, plan, period, null, null);
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(client.getId(),
                "🔄 Tu nuevo plan: " + plan.getName(),
                "Activo desde hoy (" + period.label() + "). Se renovará el " + created.getRenewalDate().format(DATE) + ".",
                "/client/subscription", "subscription"));
        return subscriptionMapper.toResponse(created);
    }

    /** Cancels at the end of the paid period: no more charges, access until renewalDate. */
    @Transactional
    public SubscriptionResponse cancelMySubscription() {
        Client client = clientService.getCurrentClient();
        Subscription sub = getActiveOrThrow(client.getId());
        if (sub.isCancelAtPeriodEnd()) {
            throw new BusinessException("La suscripción ya está cancelada");
        }
        sub.setCancelAtPeriodEnd(true);
        sub.setCancelledAt(Instant.now(clock));
        Subscription saved = subscriptionRepository.save(sub);
        events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(client.getId(),
                "Suscripción cancelada",
                "Tienes acceso hasta el " + sub.getRenewalDate().format(DATE) + ". No habrá más cobros; puedes reactivarla cuando quieras.",
                "/client/subscription", "subscription"));
        return subscriptionMapper.toResponse(saved);
    }

    @Transactional
    public SubscriptionResponse resumeMySubscription() {
        Subscription sub = getActiveOrThrow(clientService.getCurrentClientId());
        if (!sub.isCancelAtPeriodEnd()) {
            throw new BusinessException("La suscripción no está cancelada");
        }
        sub.setCancelAtPeriodEnd(false);
        sub.setCancelledAt(null);
        return subscriptionMapper.toResponse(subscriptionRepository.save(sub));
    }

    // ── Shared queries ──────────────────────────────────────────────────────

    public SubscriptionResponse getActiveByClientId(Long clientId) {
        clientService.assertCanAccess(clientId);
        return subscriptionMapper.toResponse(getActiveOrThrow(clientId));
    }

    public List<SubscriptionResponse> getHistoryByClientId(Long clientId) {
        clientService.assertCanAccess(clientId);
        return subscriptionRepository.findByClientIdOrderByStartDateDesc(clientId)
                .stream().map(subscriptionMapper::toResponse).toList();
    }

    public Optional<Subscription> findCurrent(Long clientId) {
        return subscriptionRepository.findByClientIdAndActiveTrue(clientId);
    }

    /** Plan of the client's current subscription, only while it is ACTIVE (not paused). */
    public Optional<Plan> findActivePlan(Long clientId) {
        return subscriptionRepository.findByClientIdAndActiveTrue(clientId)
                .filter(s -> s.getStatus() == SubscriptionStatus.ACTIVE)
                .map(Subscription::getPlan);
    }

    public boolean hasFeature(Long clientId, Predicate<Plan> feature) {
        return findActivePlan(clientId).map(feature::test).orElse(false);
    }

    public void requireFeature(Long clientId, Predicate<Plan> feature, String message) {
        if (!hasFeature(clientId, feature)) {
            throw new FeatureNotAvailableException(message);
        }
    }

    // ── Renewals (daily job) ────────────────────────────────────────────────

    /**
     * Rolls over every ACTIVE subscription whose period ended: either closes it (cancelled by the
     * client) or opens the next periods and publishes their charges. Each subscription is renewed in
     * its own transaction: one that fails is logged and rolled back, the rest go on.
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public RenewalRun processRenewals(LocalDate today) {
        // In a transaction like every query, so a trainer's manual run stays in his space.
        List<Long> due = readTransaction.execute(status -> subscriptionRepository
                .findByStatusAndRenewalDateLessThanEqualOrderByRenewalDateAsc(SubscriptionStatus.ACTIVE, today)
                .stream().map(Subscription::getId).toList());
        int processed = 0;
        int failed = 0;
        for (Long id : due) {
            try {
                if (Boolean.TRUE.equals(renewalTransaction.execute(status -> renew(id, today)))) {
                    processed++;
                }
            } catch (RuntimeException ex) {
                failed++;
                log.error("Renewal of subscription {} failed (rolled back, the others go on)", id, ex);
            }
        }
        if (processed > 0 || failed > 0) {
            log.info("Processed {} subscription renewals ({} failed)", processed, failed);
        }
        return new RenewalRun(processed, failed);
    }

    /** Renewals of one daily run: subscriptions renewed or closed, and those that failed. */
    public record RenewalRun(int processed, int failed) {
    }

    /** @return false when the subscription no longer needs it (changed since it was listed). */
    private boolean renew(Long id, LocalDate today) {
        Subscription sub = subscriptionRepository.findById(id).orElse(null);
        if (sub == null || sub.getStatus() != SubscriptionStatus.ACTIVE || sub.getRenewalDate().isAfter(today)) {
            return false;
        }
        if (sub.isCancelAtPeriodEnd()) {
            close(sub, sub.getRenewalDate());
            subscriptionRepository.save(sub);
            events.publishEvent(new com.adrifit.backend.notification.event.NotificationEvents.ClientNotice(sub.getClientId(),
                    "Tu suscripción ha finalizado",
                    "Tu plan " + sub.getPlan().getName() + " ha terminado. ¡Te esperamos de vuelta cuando quieras!",
                    "/client/subscription", "subscription"));
            return true;
        }
        BillingPeriod period = sub.getBillingPeriod();
        if (!BillingCalendar.isOnSchedule(sub.getBillingAnchorDate(), period, sub.getRenewalDate())) {
            // Only after a manual change in the database: periods are counted from this renewal on, so
            // the next one is a whole period away.
            log.warn("Subscription {}: renewal date {} is not on the schedule of its anchor {}; re-anchored to it",
                    sub.getId(), sub.getRenewalDate(), sub.getBillingAnchorDate());
            sub.setBillingAnchorDate(sub.getRenewalDate());
        }
        int renewals = 0;
        while (!sub.getRenewalDate().isAfter(today) && renewals < MAX_RENEWALS_PER_RUN) {
            LocalDate periodStart = sub.getRenewalDate();
            LocalDate periodEnd = BillingCalendar.nextRenewalAfter(sub.getBillingAnchorDate(), period, periodStart);
            sub.setRenewalDate(periodEnd);
            events.publishEvent(new SubscriptionChargeEvent(sub.getClientId(), sub.getId(),
                    sub.getPlan().getName(), sub.effectivePrice(), periodStart, periodEnd));
            renewals++;
        }
        subscriptionRepository.save(sub);
        return true;
    }

    @EventListener
    @Transactional
    public void onClientDeleted(ClientDeletedEvent event) {
        subscriptionRepository.deleteAll(subscriptionRepository.findByClientIdOrderByStartDateDesc(event.clientId()));
    }

    // ── internals ───────────────────────────────────────────────────────────

    private Subscription startNewSubscription(Client client, Plan plan, BillingPeriod period,
                                              java.math.BigDecimal customPrice, String customPriceNote) {
        if (customPrice == null && plan.priceFor(period) == null) {
            throw new BusinessException("El plan " + plan.getName() + " no tiene modalidad " + period.label());
        }
        LocalDate today = LocalDate.now(clock);
        subscriptionRepository.findByClientIdAndActiveTrue(client.getId()).ifPresent(current -> {
            close(current, today);
            subscriptionRepository.save(current);
        });
        subscriptionRepository.flush();

        Subscription subscription = subscriptionRepository.save(Subscription.builder()
                .clientId(client.getId())
                .plan(plan)
                .startDate(today)
                .billingAnchorDate(today)
                .renewalDate(BillingCalendar.periodStart(today, period, 1))
                .billingPeriod(period)
                .customPrice(customPrice)
                .customPriceNote(customPriceNote)
                .status(SubscriptionStatus.ACTIVE)
                .active(true)
                .build());

        events.publishEvent(new SubscriptionChargeEvent(client.getId(), subscription.getId(), plan.getName(),
                subscription.effectivePrice(), today, subscription.getRenewalDate()));
        return subscription;
    }

    private void close(Subscription sub, LocalDate endDate) {
        sub.setEndDate(endDate);
        sub.setActive(false);
        sub.setStatus(SubscriptionStatus.CANCELLED);
        if (sub.getCancelledAt() == null) {
            sub.setCancelledAt(Instant.now(clock));
        }
        events.publishEvent(new SubscriptionClosedEvent(sub.getClientId(), sub.getId()));
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private Subscription getActiveOrThrow(Long clientId) {
        return subscriptionRepository.findByClientIdAndActiveTrue(clientId)
                .orElseThrow(() -> new ResourceNotFoundException("No active subscription found for client: " + clientId));
    }
}
