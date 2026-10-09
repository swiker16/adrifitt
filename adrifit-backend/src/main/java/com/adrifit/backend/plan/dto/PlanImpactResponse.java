package com.adrifit.backend.plan.dto;

import com.adrifit.backend.plan.domain.BillingPeriod;

/**
 * Who a price change of the plan reaches, per billing period (screen 33, plan editor): a subscription
 * pays {@code customPrice} if it has one and the plan's price of its period otherwise, at its next
 * renewal. Only the trainer's space is counted (the test space has its own clients).
 *
 * @param period              billing period
 * @param activeSubscriptions current subscriptions to the plan (active or paused) that pay this period
 * @param withCustomPrice     of those, the ones with a special price: they keep paying it
 * @param cancelling          of those without a special price, the ones that end at their renewal date
 *                            (the client cancelled): they don't renew, so they never pay the new price
 */
public record PlanImpactResponse(
        BillingPeriod period,
        long activeSubscriptions,
        long withCustomPrice,
        long cancelling
) {
}
