package com.adrifit.backend.reminder.service;

import com.adrifit.backend.common.config.ClockConfig;
import java.time.Clock;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Every minute: the reminders due now (and the snoozed ones whose time came). */
@Component
public class ReminderJob {

    private static final Logger log = LoggerFactory.getLogger(ReminderJob.class);

    private final ReminderService service;
    private final Clock clock;

    public ReminderJob(ReminderService service, Clock clock) {
        this.service = service;
        this.clock = clock;
    }

    @Scheduled(cron = "${adrifit.jobs.reminders-cron:0 * * * * *}", zone = ClockConfig.ZONE)
    public void run() {
        try {
            int sent = service.tick(Instant.now(clock));
            if (sent > 0) {
                log.debug("Reminders sent: {}", sent);
            }
        } catch (RuntimeException ex) {
            // The next minute tries again; one bad run must not stop the scheduler.
            log.warn("Reminders run failed: {}", ex.getMessage(), ex);
        }
    }
}
