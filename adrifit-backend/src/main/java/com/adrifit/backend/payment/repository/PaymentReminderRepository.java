package com.adrifit.backend.payment.repository;

import com.adrifit.backend.payment.domain.PaymentReminder;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PaymentReminderRepository extends JpaRepository<PaymentReminder, Long> {

    List<PaymentReminder> findByPaymentIdOrderBySentAtDescIdDesc(Long paymentId);

    /** The latest reminder of each charge (one query for the whole list). */
    @Query("""
            SELECT r FROM PaymentReminder r
            WHERE r.paymentId IN :ids
              AND r.sentAt = (SELECT MAX(r2.sentAt) FROM PaymentReminder r2 WHERE r2.paymentId = r.paymentId)
            """)
    List<PaymentReminder> findLatestOf(@Param("ids") Collection<Long> ids);

    /** Charges that already got a reminder that day (any kind: the daily job doesn't send a second one). */
    @Query("SELECT DISTINCT r.paymentId FROM PaymentReminder r WHERE r.remindDay = :day")
    List<Long> findPaymentIdsRemindedOn(@Param("day") LocalDate day);

    /** Charges of {@code ids} the trainer already reminded that day (one manual reminder per day). */
    @Query("SELECT DISTINCT r.paymentId FROM PaymentReminder r WHERE r.paymentId IN :ids AND r.automatic = false AND r.remindDay = :day")
    List<Long> findManuallyRemindedOn(@Param("ids") Collection<Long> ids, @Param("day") LocalDate day);
}
