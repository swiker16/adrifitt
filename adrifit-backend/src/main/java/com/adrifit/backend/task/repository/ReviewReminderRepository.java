package com.adrifit.backend.task.repository;

import com.adrifit.backend.task.domain.ReviewReminder;
import java.time.LocalDate;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** JPQL, so the trainer's space filter applies (see the filter on ReviewReminder). */
public interface ReviewReminderRepository extends JpaRepository<ReviewReminder, Long> {

    /** [clientId, last sentAt] of every client that got a reminder (one query for the whole schedule). */
    @Query("SELECT r.clientId, MAX(r.sentAt) FROM ReviewReminder r GROUP BY r.clientId")
    List<Object[]> lastSentAtByClient();

    /** Clients already reminded that day (one reminder per client and day). */
    @Query("SELECT DISTINCT r.clientId FROM ReviewReminder r WHERE r.remindDay = :day")
    List<Long> clientsRemindedOn(@Param("day") LocalDate day);
}
