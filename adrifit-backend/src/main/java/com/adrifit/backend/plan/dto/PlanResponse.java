package com.adrifit.backend.plan.dto;

import com.adrifit.backend.plan.domain.BillingPeriod;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

public record PlanResponse(
        Long id,
        String name,
        String description,
        BigDecimal monthlyPrice,
        BigDecimal quarterlyPrice,
        BigDecimal semiannualPrice,
        BigDecimal annualPrice,
        /* Offered billing periods with the per-month equivalent and saving vs. paying monthly. */
        List<PeriodPrice> prices,
        List<String> features,
        Integer reviewFrequencyDays,
        boolean messagingEnabled,
        boolean analyticsEnabled,
        boolean pdfExportEnabled,
        boolean prioritySupport,
        boolean active,
        /** Premium questionnaire and body measurements in every check-in. */
        boolean bodyMeasurements,
        Instant createdAt,
        /*
         * Only for the trainer (the catalogue is public): clients and income of the plan in his space.
         * Absent from the JSON for clients and visitors.
         */
        @JsonInclude(JsonInclude.Include.NON_NULL)
        PlanStats stats
) {

    /** Same plan with the trainer's figures. */
    public PlanResponse withStats(PlanStats value) {
        return new PlanResponse(id, name, description, monthlyPrice, quarterlyPrice, semiannualPrice, annualPrice,
                prices, features, reviewFrequencyDays, messagingEnabled, analyticsEnabled, pdfExportEnabled,
                prioritySupport, active, bodyMeasurements, createdAt, value);
    }

    /**
     * Clients and income of a plan in the trainer's space (screen 32, "Planes"). The MRR is counted
     * like the business overview: what the active subscriptions really pay, per month.
     *
     * @param activeClients      active subscriptions
     * @param pausedClients      paused subscriptions (still the client's current plan)
     * @param mrr                monthly equivalent of what the active subscriptions pay
     * @param subscriptionsCount every subscription to the plan, past and current ("N en el historial")
     * @param deletable          no subscription in any space references it: it can be deleted for good
     * @param sampleClients      up to 3 clients with an active subscription, newest first (avatars)
     */
    public record PlanStats(
            long activeClients,
            long pausedClients,
            BigDecimal mrr,
            long subscriptionsCount,
            boolean deletable,
            List<SampleClient> sampleClients
    ) {
    }

    public record SampleClient(Long id, String name, String initials) {
    }

    public record PeriodPrice(
            BillingPeriod period,
            int months,
            BigDecimal price,
            BigDecimal monthlyEquivalent,
            int savingPercent
    ) {
    }
}
