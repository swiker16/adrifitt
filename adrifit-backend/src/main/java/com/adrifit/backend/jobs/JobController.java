package com.adrifit.backend.jobs;

import java.time.Clock;
import java.time.LocalDate;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class JobController {

    private final DailyJobs dailyJobs;
    private final Clock clock;

    public JobController(DailyJobs dailyJobs, Clock clock) {
        this.dailyJobs = dailyJobs;
        this.clock = clock;
    }

    /** Lets the trainer run renewals and review reminders now instead of waiting for the cron (409 if already running). */
    @PostMapping("/api/jobs/daily/run")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<DailyJobs.DailyJobResult> runNow() {
        return ResponseEntity.ok(dailyJobs.run(LocalDate.now(clock)));
    }
}
