package com.adrifit.backend.jobs;

import com.adrifit.backend.common.config.ClockConfig;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.payment.service.PaymentService;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.subscription.service.SubscriptionService.RenewalRun;
import com.adrifit.backend.task.service.TaskService;
import java.time.Clock;
import java.time.LocalDate;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Daily housekeeping: subscription renewals (monthly charges / end of cancelled subscriptions),
 * periodic review reminders and the GDPR retention periods (RetentionService). Runs on
 * {@code adrifit.jobs.daily-cron} (Spanish time) and can also
 * be launched by the trainer from the app; never twice at the same time ({@link JobLock}).
 *
 * <p>Each step runs on its own: one that fails is logged and the next ones still run (payment and
 * review reminders go out even if a renewal fails), and each subscription is renewed in its own
 * transaction.
 */
@Component
public class DailyJobs {

    private static final Logger log = LoggerFactory.getLogger(DailyJobs.class);

    private final SubscriptionService subscriptionService;
    private final TaskService taskService;
    private final PaymentService paymentService;
    private final JobLock lock;
    private final DailyJobRuns runs;
    private final Clock clock;
    private final com.adrifit.backend.privacy.RetentionService retention;

    public DailyJobs(SubscriptionService subscriptionService, TaskService taskService, PaymentService paymentService,
                     JobLock lock, DailyJobRuns runs, Clock clock, com.adrifit.backend.privacy.RetentionService retention) {
        this.retention = retention;
        this.subscriptionService = subscriptionService;
        this.taskService = taskService;
        this.paymentService = paymentService;
        this.lock = lock;
        this.runs = runs;
        this.clock = clock;
    }

    @Scheduled(cron = "${adrifit.jobs.daily-cron:0 0 6 * * *}", zone = ClockConfig.ZONE)
    public void scheduledRun() {
        try {
            if (lock.runExclusively(() -> runSteps(LocalDate.now(clock), false)).isEmpty()) {
                log.warn("Daily jobs skipped: another run is still in progress");
            }
        } catch (RuntimeException ex) {
            log.error("Daily jobs failed", ex);
        }
    }

    /** Runs the daily jobs for {@code today}; refused (409) while another run is in progress. */
    public DailyJobResult run(LocalDate today) {
        return lock.runExclusively(() -> runSteps(today, true)).orElseThrow(() -> new BusinessException(
                "Las tareas diarias ya se están ejecutando. Espera un momento y vuelve a intentarlo."));
    }

    private DailyJobResult runSteps(LocalDate today, boolean manual) {
        DailyJobRuns.Start start = runs.start();
        int[] failedSteps = {0};
        RenewalRun renewals = step("renewals", failedSteps, () -> subscriptionService.processRenewals(today), new RenewalRun(0, 0));
        int reviewReminders = step("review reminders", failedSteps, () -> taskService.remindUpcomingReviews(today), 0);
        int reviews = step("review tasks", failedSteps, () -> taskService.generateReviewTasks(today), 0);
        int reminders = step("payment reminders", failedSteps, () -> paymentService.remindOverdue(today), 0);
        // GDPR storage limitation: old requests and e-mails go, former clients are flagged to the trainer. Only in the
        // scheduled run: it works on both spaces, and a manual run of the test trainer must only touch his.
        if (!manual) {
            step("privacy retention", failedSteps, () -> retention.apply(today), null);
        }
        int errors = renewals.failed() + failedSteps[0];
        log.info("Daily jobs done: {} renewals, {} review tasks, {} review reminders, {} payment reminders, {} errors",
                renewals.processed(), reviews, reviewReminders, reminders, errors);
        // A run launched by a trainer only touched his space (see SubscriptionService.processRenewals).
        runs.record(start, manual, manual ? runs.currentSpace() : java.util.Optional.empty(), errors);
        return new DailyJobResult(renewals.processed(), reviews, reminders, reviewReminders, errors);
    }

    private static <T> T step(String name, int[] failedSteps, Supplier<T> step, T fallback) {
        try {
            return step.get();
        } catch (RuntimeException ex) {
            failedSteps[0]++;
            log.error("Daily jobs: step '{}' failed, going on with the next ones", name, ex);
            return fallback;
        }
    }

    /** {@code errors}: subscriptions whose renewal failed plus steps that failed (details in the log). */
    public record DailyJobResult(int subscriptionsProcessed, int reviewTasksCreated, int paymentRemindersSent,
                                 int reviewRemindersSent, int errors) {
    }
}
