package com.adrifit.backend.reminder.repository;

import com.adrifit.backend.reminder.domain.ClientReminder;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClientReminderRepository extends JpaRepository<ClientReminder, Long> {

    List<ClientReminder> findByClientIdOrderByRemindTimeAscIdAsc(Long clientId);

    Optional<ClientReminder> findByIdAndClientId(Long id, Long clientId);

    long countByClientId(Long clientId);

    /** Enabled reminders whose hour is in [from, to] ("HH:mm" strings sort like hours). */
    List<ClientReminder> findByEnabledTrueAndRemindTimeBetween(String from, String to);
}
