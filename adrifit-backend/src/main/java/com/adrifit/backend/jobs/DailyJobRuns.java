package com.adrifit.backend.jobs;

import com.adrifit.backend.common.space.SpaceContext;
import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Keeps each run of the daily job and tells the trainer when the last one was (Cobros: "Renovaciones
 * automáticas cada día a las 6:00 · última ejecución hoy, 6:00 (3 cobros creados)").
 *
 * <p>Test space: a run launched by a trainer is only seen from his space (it only touched his space);
 * the scheduled run is seen from both, each with the charges created for its own clients.
 */
@Component
public class DailyJobRuns {

    private static final Logger log = LoggerFactory.getLogger(DailyJobRuns.class);
    /** "s m h * * *" with a fixed second, minute and hour, every day. */
    private static final Pattern DAILY_CRON = Pattern.compile("^(\\d{1,2})\\s+(\\d{1,2})\\s+(\\d{1,2})\\s+[*?]\\s+\\*\\s+[*?]$");

    private final DailyJobRunRepository repository;
    private final JdbcTemplate jdbc;
    private final SpaceContext space;
    private final Clock clock;
    private final String scheduledTime;

    public DailyJobRuns(DailyJobRunRepository repository, JdbcTemplate jdbc, SpaceContext space, Clock clock,
                        @Value("${adrifit.jobs.daily-cron:0 0 6 * * *}") String cron) {
        this.repository = repository;
        this.jdbc = jdbc;
        this.space = space;
        this.clock = clock;
        this.scheduledTime = dailyTime(cron);
    }

    /** Space of the trainer launching a run now (empty for the scheduled run). Read before the run starts. */
    public Optional<Boolean> currentSpace() {
        return space.trainerSpace();
    }

    /**
     * Start of a run: the time and the highest payment id so far. The charges of the run are the ones
     * with a higher id (ids only go up; timestamps can tie or round past the start on a coarse clock).
     */
    public Start start() {
        Long lastPaymentId = null;
        try {
            lastPaymentId = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM payments", Long.class);
        } catch (RuntimeException ex) {
            log.warn("Could not read the last payment before the daily job: {}", ex.getMessage());
        }
        return new Start(Instant.now(clock), lastPaymentId);
    }

    /** Saves a finished run. Never fails the job: a problem here is only logged. */
    public void record(Start start, boolean manual, Optional<Boolean> runSpace, int errors) {
        try {
            int[] charges = {0, 0};
            if (start.lastPaymentId() != null) {
                // Renewal charges created by the run, apart for each space (plain SQL: every space).
                jdbc.query("SELECT c.sandbox, COUNT(*) FROM payments p JOIN clients c ON c.id = p.client_id "
                                + "WHERE p.subscription_id IS NOT NULL AND p.id > ? GROUP BY c.sandbox",
                        rs -> {
                            charges[rs.getBoolean(1) ? 1 : 0] = rs.getInt(2);
                        },
                        start.lastPaymentId());
            }
            repository.save(DailyJobRun.builder()
                    .startedAt(start.at())
                    .finishedAt(Instant.now(clock))
                    .manual(manual)
                    .sandbox(runSpace.orElse(null))
                    .chargesCreated(charges[0])
                    .testChargesCreated(charges[1])
                    .errors(errors)
                    .build());
        } catch (RuntimeException ex) {
            log.warn("Could not save the run of the daily job: {}", ex.getMessage());
        }
    }

    /** The last run the current trainer can see (or none yet) and the time of the scheduled run. */
    public LastRunResponse last() {
        Optional<Boolean> trainerSpace = space.trainerSpace();
        Optional<DailyJobRun> run = trainerSpace.isPresent()
                ? repository.findFirstBySandboxIsNullOrSandboxOrderByFinishedAtDescIdDesc(trainerSpace.get())
                : repository.findFirstByOrderByFinishedAtDescIdDesc();
        if (run.isEmpty()) {
            return new LastRunResponse(null, null, null, null, null, scheduledTime);
        }
        DailyJobRun r = run.get();
        boolean test = trainerSpace.orElse(false);
        return new LastRunResponse(r.getStartedAt(), r.getFinishedAt(), r.isManual(),
                test ? r.getTestChargesCreated() : r.getChargesCreated(), r.getErrors(), scheduledTime);
    }

    /** "6:00" for "0 0 6 * * *"; null when the schedule isn't once a day at a fixed time. */
    static String dailyTime(String cron) {
        Matcher m = cron == null ? null : DAILY_CRON.matcher(cron.trim());
        if (m == null || !m.matches()) {
            return null;
        }
        int minute = Integer.parseInt(m.group(2));
        int hour = Integer.parseInt(m.group(3));
        return hour < 24 && minute < 60 ? hour + ":" + (minute < 10 ? "0" : "") + minute : null;
    }

    public record Start(Instant at, Long lastPaymentId) {
    }

    /**
     * Last run of the daily job: all null except {@code scheduledTime} before the first one.
     * {@code chargesCreated}: renewal charges it created in the trainer's space.
     */
    public record LastRunResponse(Instant startedAt, Instant finishedAt, Boolean manual, Integer chargesCreated,
                                  Integer errors, String scheduledTime) {
    }
}
