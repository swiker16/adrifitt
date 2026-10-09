package com.adrifit.backend.reminder.repository;

import com.adrifit.backend.reminder.domain.ReminderDelivery;
import com.adrifit.backend.reminder.domain.ReminderDelivery.Status;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ReminderDeliveryRepository extends JpaRepository<ReminderDelivery, Long> {

    boolean existsByReminderIdAndSlotAt(Long reminderId, Instant slotAt);

    List<ReminderDelivery> findByStatusAndDueAtLessThanEqualOrderByDueAt(Status status, Instant now);

    Optional<ReminderDelivery> findByTokenHash(String tokenHash);

    /** Takes a pending delivery to send it (0 = another run already did). */
    @Modifying
    @Query("""
            UPDATE ReminderDelivery d SET d.status = com.adrifit.backend.reminder.domain.ReminderDelivery.Status.SENT,
                   d.sentAt = :now, d.tokenHash = :tokenHash
            WHERE d.id = :id AND d.status = com.adrifit.backend.reminder.domain.ReminderDelivery.Status.PENDING
            """)
    int claim(@Param("id") Long id, @Param("now") Instant now, @Param("tokenHash") String tokenHash);

    /** Old ones are no longer needed (the buttons stop working after a day anyway). */
    @Modifying
    @Query("DELETE FROM ReminderDelivery d WHERE d.slotAt < :before")
    int deleteOlderThan(@Param("before") Instant before);
}
