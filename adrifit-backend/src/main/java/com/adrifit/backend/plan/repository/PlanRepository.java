package com.adrifit.backend.plan.repository;

import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PlanRepository extends JpaRepository<Plan, Long> {

    List<Plan> findByActiveTrueOrderByMonthlyPriceAsc();

    List<Plan> findAllByOrderByMonthlyPriceAsc();

    boolean existsByNameIgnoreCase(String name);

    /** Another plan already has that name (renaming one). */
    boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);

    @Query("SELECT COUNT(s) FROM com.adrifit.backend.subscription.domain.Subscription s WHERE s.plan.id = :planId AND s.active = true")
    long countActiveSubscriptionsByPlanId(Long planId);

    // ── Trainer's figures per plan (screen 32): a fixed number of queries for any number of plans ──
    // JPQL queries on Subscription go through the "space" filter (trainer's space only).

    /** Subscriptions of those plans in the given states, with their plan (for the MRR). */
    @Query("SELECT s FROM com.adrifit.backend.subscription.domain.Subscription s JOIN FETCH s.plan p "
            + "WHERE p.id IN :planIds AND s.status IN :statuses")
    List<Subscription> findSubscriptionsOfPlans(@Param("planIds") Collection<Long> planIds,
                                                @Param("statuses") Collection<SubscriptionStatus> statuses);

    /** [planId, number of subscriptions] for those plans, past and current. */
    @Query("SELECT s.plan.id, COUNT(s) FROM com.adrifit.backend.subscription.domain.Subscription s "
            + "WHERE s.plan.id IN :planIds GROUP BY s.plan.id")
    List<Object[]> countSubscriptionsByPlanIds(@Param("planIds") Collection<Long> planIds);

    /**
     * Who a price change reaches (screen 33): [billing period, subscriptions, with a special price,
     * without a special price but ending at their renewal] for the subscriptions of the plan in those
     * states, one row per period that has any. One query; goes through the "space" filter.
     */
    @Query("SELECT s.billingPeriod, COUNT(s), "
            + "SUM(CASE WHEN s.customPrice IS NOT NULL THEN 1 ELSE 0 END), "
            + "SUM(CASE WHEN s.customPrice IS NULL AND s.cancelAtPeriodEnd = true THEN 1 ELSE 0 END) "
            + "FROM com.adrifit.backend.subscription.domain.Subscription s "
            + "WHERE s.plan.id = :planId AND s.status IN :statuses GROUP BY s.billingPeriod")
    List<Object[]> countRenewalsByPeriod(@Param("planId") Long planId,
                                         @Param("statuses") Collection<SubscriptionStatus> statuses);

    /**
     * Those clients that have a charge in that state due before that day (overdue when PENDING), in one
     * query. Payments go through the "space" filter.
     */
    @Query("SELECT DISTINCT p.clientId FROM com.adrifit.backend.payment.domain.Payment p "
            + "WHERE p.clientId IN :clientIds AND p.status = :status AND p.dueDate < :before")
    List<Long> findClientsWithPaymentsDueBefore(@Param("clientIds") Collection<Long> clientIds,
                                                @Param("status") com.adrifit.backend.payment.domain.PaymentStatus status,
                                                @Param("before") java.time.LocalDate before);

    /** [id, first name, last name] of those clients (not the whole client: no photo). */
    @Query("SELECT c.id, c.firstName, c.lastName FROM com.adrifit.backend.client.domain.Client c WHERE c.id IN :ids")
    List<Object[]> findClientNames(@Param("ids") Collection<Long> ids);

    /**
     * Plans (among those) that some subscription references, in ANY space: native SQL, so the space
     * filter does not apply. Such a plan can't be deleted (the subscriptions point to it).
     */
    @Query(value = "SELECT DISTINCT plan_id FROM subscriptions WHERE plan_id IN (:planIds)", nativeQuery = true)
    List<Number> findPlanIdsWithAnySubscription(@Param("planIds") Collection<Long> planIds);
}
