package com.adrifit.backend.payment.repository;

import com.adrifit.backend.payment.domain.Payment;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.plan.domain.BillingPeriod;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PaymentRepository extends JpaRepository<Payment, Long> {

    List<Payment> findAllByOrderByDueDateDescIdDesc();

    List<Payment> findByStatusOrderByDueDateAscIdAsc(PaymentStatus status);

    List<Payment> findByClientIdOrderByDueDateDescIdDesc(Long clientId);

    List<Payment> findBySubscriptionIdAndStatus(Long subscriptionId, PaymentStatus status);

    List<Payment> findByClientIdAndStatus(Long clientId, PaymentStatus status);

    List<Payment> findByStatusAndPaidAtBetween(PaymentStatus status, Instant from, Instant to);

    /** Without an upper bound: a payment just marked as paid always counts, whatever the clock does. */
    List<Payment> findByStatusAndPaidAtGreaterThanEqual(PaymentStatus status, Instant from);

    List<Payment> findByStatus(PaymentStatus status);

    List<Payment> findByClientId(Long clientId);

    boolean existsBySubscriptionIdAndPeriodStart(Long subscriptionId, LocalDate periodStart);

    /** Several charges by id in one query: a query, so the trainer's space filter applies (other space = missing). */
    @Query("SELECT p FROM Payment p WHERE p.id IN :ids")
    List<Payment> findByIdIn(@Param("ids") Collection<Long> ids);

    /** Plan and billing period of the subscriptions behind some charges, in one query. */
    @Query("""
            SELECT s.id AS subscriptionId, pl.name AS planName, s.billingPeriod AS billingPeriod
            FROM Subscription s JOIN s.plan pl
            WHERE s.id IN :ids
            """)
    List<SubscriptionPlan> findPlansOfSubscriptions(@Param("ids") Collection<Long> ids);

    interface SubscriptionPlan {
        Long getSubscriptionId();

        String getPlanName();

        BillingPeriod getBillingPeriod();
    }
}
