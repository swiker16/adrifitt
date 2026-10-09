package com.adrifit.backend.plan.dto;

import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A client with a current subscription (active or paused) to the plan, for "Clientes con este plan"
 * (screen 34, plan detail). Only the trainer's space.
 *
 * @param clientId           client (row link to the client's file)
 * @param firstName          client's first name
 * @param lastName           client's last name (may be null)
 * @param status             ACTIVE or PAUSED
 * @param billingPeriod      how often the client pays
 * @param effectivePrice     what the client pays every period (special price if any, else the plan's)
 * @param monthlyEquivalent  that price per month (the MRR counts it for the active ones)
 * @param customPrice        special price agreed with the client, null when paying the plan's price
 * @param renewalDate        next renewal; the last day of access when {@code cancelAtPeriodEnd}
 * @param cancelAtPeriodEnd  the client cancelled: it ends at the renewal date without charging
 * @param startDate          when the client started this subscription
 * @param hasOverduePayment  the client has a pending charge past its due date
 */
public record PlanSubscriberResponse(
        Long clientId,
        String firstName,
        String lastName,
        SubscriptionStatus status,
        BillingPeriod billingPeriod,
        BigDecimal effectivePrice,
        BigDecimal monthlyEquivalent,
        BigDecimal customPrice,
        LocalDate renewalDate,
        boolean cancelAtPeriodEnd,
        LocalDate startDate,
        boolean hasOverduePayment
) {
}
