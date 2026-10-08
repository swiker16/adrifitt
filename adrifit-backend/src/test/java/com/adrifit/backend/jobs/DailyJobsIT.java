package com.adrifit.backend.jobs;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.subscription.event.SubscriptionChargeEvent;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Daily job: renewals counted from the start date, one charge per period, one transaction per
 * subscription (a failing one doesn't stop the rest nor the reminders) and never two runs at once.
 */
class DailyJobsIT extends AbstractIntegrationTest {

    /** Makes the renewal of the chosen clients fail inside their transaction. */
    static class FailingRenewal {
        final Set<Long> clients = ConcurrentHashMap.newKeySet();

        @EventListener
        public void onCharge(SubscriptionChargeEvent event) {
            if (clients.contains(event.clientId())) {
                throw new IllegalStateException("Simulated failure renewing client " + event.clientId());
            }
        }
    }

    @TestConfiguration
    static class FailingRenewalConfig {
        @Bean
        FailingRenewal failingRenewal() {
            return new FailingRenewal();
        }
    }

    @Autowired
    private DailyJobs dailyJobs;

    @Autowired
    private JobLock jobLock;

    @Autowired
    private FailingRenewal failingRenewal;

    private String trainer;
    private Long clientId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Básica");
    }

    @AfterEach
    void stopFailing() {
        failingRenewal.clients.clear();
    }

    /** Subscription started on {@code start} and due on {@code renewal}; its first charge covers start → renewal. */
    private void schedule(Long client, String start, String renewal) {
        LocalDate startDate = LocalDate.parse(start);
        LocalDate renewalDate = LocalDate.parse(renewal);
        jdbc.update("UPDATE subscriptions SET start_date = ?, billing_anchor_date = ?, renewal_date = ? WHERE client_id = ?",
                startDate, startDate, renewalDate, client);
        jdbc.update("UPDATE payments SET period_start = ?, period_end = ?, due_date = ? WHERE client_id = ?",
                startDate, renewalDate, startDate, client);
    }

    private LocalDate renewalDate(Long client) {
        return jdbc.queryForObject("SELECT renewal_date FROM subscriptions WHERE client_id = ?", java.sql.Date.class, client)
                .toLocalDate();
    }

    private List<String> periods(Long client, String from) {
        return jdbc.queryForList("SELECT period_start, period_end FROM payments WHERE client_id = ? AND period_start >= ? "
                        + "ORDER BY period_start", client, LocalDate.parse(from)).stream()
                .map(r -> r.get("period_start") + " -> " + r.get("period_end")).toList();
    }

    @Test
    void renewals_followTheStartDate_acrossMonthEndsAndALeapYear() {
        schedule(clientId, "2028-01-31", "2028-02-29");

        dailyJobs.run(LocalDate.parse("2028-02-29"));
        assertThat(renewalDate(clientId)).isEqualTo("2028-03-31");
        dailyJobs.run(LocalDate.parse("2028-03-31"));
        assertThat(renewalDate(clientId)).isEqualTo("2028-04-30");
        dailyJobs.run(LocalDate.parse("2028-04-30"));
        assertThat(renewalDate(clientId)).isEqualTo("2028-05-31");

        assertThat(periods(clientId, "2028-02-29")).containsExactly(
                "2028-02-29 -> 2028-03-31", "2028-03-31 -> 2028-04-30", "2028-04-30 -> 2028-05-31");
    }

    @Test
    void lateRun_catchesUpEveryPeriodOnItsOwnDay() {
        schedule(clientId, "2025-12-31", "2026-01-31");

        DailyJobs.DailyJobResult result = dailyJobs.run(LocalDate.parse("2026-04-01"));

        assertThat(result.subscriptionsProcessed()).isEqualTo(1);
        assertThat(result.errors()).isZero();
        assertThat(renewalDate(clientId)).isEqualTo("2026-04-30");
        assertThat(periods(clientId, "2026-01-31")).containsExactly(
                "2026-01-31 -> 2026-02-28", "2026-02-28 -> 2026-03-31", "2026-03-31 -> 2026-04-30");
    }

    @Test
    void aPeriodIsChargedOnlyOnce() {
        LocalDate today = LocalDate.now();
        schedule(clientId, today.minusMonths(1).toString(), today.toString());
        dailyJobs.run(today);
        assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ? AND period_start = ?", clientId, today)).isEqualTo(1);

        // A second run that still saw the old renewal date (e.g. two runs at once) doesn't charge it again.
        jdbc.update("UPDATE subscriptions SET renewal_date = ? WHERE client_id = ?", today, clientId);
        dailyJobs.run(today);
        assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ? AND period_start = ?", clientId, today)).isEqualTo(1);
        assertThat(renewalDate(clientId)).isEqualTo(today.plusMonths(1));

        // And the database refuses it anyway (unique index of V22).
        Long paymentId = jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ? AND period_start = ?", Long.class,
                clientId, today);
        assertThatThrownBy(() -> jdbc.update("INSERT INTO payments (client_id, subscription_id, concept, amount, currency, status, "
                + "due_date, period_start, period_end, failed_attempts, created_at) SELECT client_id, subscription_id, concept, amount, "
                + "currency, status, due_date, period_start, period_end, 0, created_at FROM payments WHERE id = ?", paymentId))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void oneFailingSubscription_isRolledBack_andTheRestAndTheRemindersGoOn() {
        LocalDate today = LocalDate.now();
        Long bea = createClient(trainer, "bea", "bea@mail.com", "bea12345", "Básica");
        schedule(clientId, today.minusMonths(1).toString(), today.toString());
        schedule(bea, today.minusMonths(1).toString(), today.toString());
        // Ana also has a charge one day overdue: its reminder must go out even though her renewal fails.
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ?", today.minusDays(1), clientId);
        failingRenewal.clients.add(clientId);

        DailyJobs.DailyJobResult result = dailyJobs.run(today);

        assertThat(result.errors()).isEqualTo(1);
        assertThat(result.subscriptionsProcessed()).isEqualTo(1);
        // Ana: nothing of her renewal was saved.
        assertThat(renewalDate(clientId)).isEqualTo(today);
        assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ? AND period_start = ?", clientId, today)).isZero();
        // Bea: renewed and charged.
        assertThat(renewalDate(bea)).isEqualTo(today.plusMonths(1));
        assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ? AND period_start = ?", bea, today)).isEqualTo(1);
        // Reminders: Ana's overdue charge (1 day) and Bea's new charge due today.
        assertThat(result.paymentRemindersSent()).isEqualTo(2);

        // Next day, once the problem is gone, Ana's renewal goes through.
        failingRenewal.clients.clear();
        assertThat(dailyJobs.run(today).subscriptionsProcessed()).isEqualTo(1);
        assertThat(renewalDate(clientId)).isEqualTo(today.plusMonths(1));
    }

    @Test
    void reactivatedAfterItsRenewalDate_countsThePeriodsFromThatDay() {
        LocalDate today = LocalDate.now();
        patch("/api/clients/" + clientId + "/subscription/status", Map.of("status", "PAUSED"), trainer);
        jdbc.update("UPDATE subscriptions SET renewal_date = ? WHERE client_id = ?", today.minusDays(10), clientId);

        ResponseEntity<Map<String, Object>> active = patch("/api/clients/" + clientId + "/subscription/status",
                Map.of("status", "ACTIVE"), trainer);

        assertThat(active.getBody()).containsEntry("renewalDate", today.toString());
        assertThat(jdbc.queryForObject("SELECT billing_anchor_date FROM subscriptions WHERE client_id = ?", java.sql.Date.class,
                clientId).toLocalDate()).isEqualTo(today);
    }

    @Test
    void manualRun_whileAnotherRunIsGoing_isRefused() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CompletableFuture<Optional<String>> running = CompletableFuture.supplyAsync(() -> jobLock.runExclusively(() -> {
            started.countDown();
            try {
                release.await(30, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return "scheduled run";
        }));
        try {
            assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
            ResponseEntity<Map<String, Object>> busy = post("/api/jobs/daily/run", Map.of(), trainer);
            assertThat(busy.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
            assertThat((String) busy.getBody().get("message")).contains("ya se están ejecutando");
        } finally {
            release.countDown();
        }
        assertThat(running.get(10, TimeUnit.SECONDS)).contains("scheduled run");
        assertThat(post("/api/jobs/daily/run", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
    }
}
