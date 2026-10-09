package com.adrifit.backend.subscription.repository;

import com.adrifit.backend.subscription.domain.Subscription;
import com.adrifit.backend.subscription.domain.SubscriptionStatus;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SubscriptionRepository extends JpaRepository<Subscription, Long> {

    Optional<Subscription> findByClientIdAndActiveTrue(Long clientId);

    List<Subscription> findByClientIdOrderByStartDateDesc(Long clientId);

    List<Subscription> findByStatus(SubscriptionStatus status);

    long countByStatus(SubscriptionStatus status);

    long countByStatusAndRenewalDateLessThanEqual(SubscriptionStatus status, LocalDate date);

    long countByStatusAndRenewalDateBetween(SubscriptionStatus status, LocalDate from, LocalDate to);

    List<Subscription> findByStatusAndRenewalDateBetweenOrderByRenewalDateAsc(SubscriptionStatus status, LocalDate from, LocalDate to);

    List<Subscription> findByStatusAndRenewalDateLessThanEqualOrderByRenewalDateAsc(SubscriptionStatus status, LocalDate date);

    List<Subscription> findByActiveTrue();

    long countByStatusAndEndDateBetween(SubscriptionStatus status, LocalDate from, LocalDate to);

    /**
     * End date of every cancellation ("baja") between both days. A plan change also closes the
     * subscription (a new one starts that same day for the client): that is not a cancellation.
     */
    @Query("""
            SELECT s.endDate FROM Subscription s
            WHERE s.status = :cancelled AND s.endDate BETWEEN :from AND :to
              AND NOT EXISTS (SELECT n.id FROM Subscription n
                              WHERE n.clientId = s.clientId AND n.id <> s.id AND n.startDate = s.endDate)
            """)
    List<LocalDate> findCancellationDates(@Param("cancelled") SubscriptionStatus cancelled,
                                          @Param("from") LocalDate from, @Param("to") LocalDate to);
}
