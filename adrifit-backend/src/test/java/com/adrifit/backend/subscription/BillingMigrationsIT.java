package com.adrifit.backend.subscription;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.adrifit.backend.support.AbstractIntegrationTest;
import db.migration.V22__unique_payment_per_subscription_period;
import db.migration.V23__subscription_billing_anchor;
import java.sql.Connection;
import java.time.LocalDate;
import javax.sql.DataSource;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;

/** V22 and V23 on a database that already has subscriptions and charges: nothing is deleted or moved. */
class BillingMigrationsIT extends AbstractIntegrationTest {

    @Autowired
    private DataSource dataSource;

    private void migrate(BaseJavaMigration migration) throws Exception {
        try (Connection c = dataSource.getConnection()) {
            Context context = mock(Context.class);
            when(context.getConnection()).thenReturn(c);
            migration.migrate(context);
        }
    }

    private void duplicateCharge(Long paymentId) {
        jdbc.update("INSERT INTO payments (client_id, subscription_id, concept, amount, currency, status, due_date, period_start, "
                + "period_end, failed_attempts, created_at) SELECT client_id, subscription_id, concept, amount, currency, status, "
                + "due_date, period_start, period_end, 0, created_at FROM payments WHERE id = ?", paymentId);
    }

    @Test
    void v22_withDuplicatedCharges_skipsTheIndexAndKeepsThem_thenCreatesItOnceCleaned() throws Exception {
        Long clientId = createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        Long paymentId = jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ?", Long.class, clientId);
        jdbc.execute("DROP INDEX IF EXISTS ux_payments_subscription_period");
        try {
            duplicateCharge(paymentId);

            migrate(new V22__unique_payment_per_subscription_period());

            assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ?", clientId)).as("nothing deleted").isEqualTo(2);
            duplicateCharge(paymentId);
            assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ?", clientId)).as("no index yet").isEqualTo(3);

            jdbc.update("DELETE FROM payments WHERE client_id = ? AND id <> ?", clientId, paymentId);
            migrate(new V22__unique_payment_per_subscription_period());

            assertThatThrownBy(() -> duplicateCharge(paymentId)).isInstanceOf(DataIntegrityViolationException.class);
        } finally {
            jdbc.update("DELETE FROM payments WHERE client_id = ? AND id <> ?", clientId, paymentId);
            jdbc.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_subscription_period ON payments (subscription_id, period_start)");
        }
    }

    @Test
    void v23_existingSubscriptions_keepTheirRenewalDate() throws Exception {
        String trainer = trainerToken();
        Long aligned = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        Long drifted = createClient(trainer, "bea", "bea@mail.com", "bea12345");
        Long quarterly = createClient(trainer, "eva", "eva@mail.com", "eva12345");
        setDates(aligned, "2026-01-31", "2026-02-28", "MONTHLY");
        setDates(drifted, "2026-01-31", "2026-03-28", "MONTHLY");
        setDates(quarterly, "2025-11-30", "2026-05-30", "QUARTERLY");
        jdbc.execute("ALTER TABLE subscriptions DROP COLUMN billing_anchor_date");
        try {
            migrate(new V23__subscription_billing_anchor());

            assertThat(anchor(aligned)).isEqualTo("2026-01-31");
            assertThat(anchor(drifted)).as("keeps its current day").isEqualTo("2026-03-28");
            assertThat(anchor(quarterly)).isEqualTo("2025-11-30");
            assertThat(jdbc.queryForObject("SELECT renewal_date FROM subscriptions WHERE client_id = ?", java.sql.Date.class, drifted)
                    .toLocalDate()).isEqualTo("2026-03-28");
        } finally {
            jdbc.execute("ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_anchor_date DATE");
            jdbc.update("UPDATE subscriptions SET billing_anchor_date = start_date WHERE billing_anchor_date IS NULL");
            jdbc.execute("ALTER TABLE subscriptions ALTER COLUMN billing_anchor_date SET NOT NULL");
        }
    }

    private void setDates(Long clientId, String start, String renewal, String period) {
        jdbc.update("UPDATE subscriptions SET start_date = ?, renewal_date = ?, billing_period = ? WHERE client_id = ?",
                LocalDate.parse(start), LocalDate.parse(renewal), period, clientId);
    }

    private LocalDate anchor(Long clientId) {
        return jdbc.queryForObject("SELECT billing_anchor_date FROM subscriptions WHERE client_id = ?", java.sql.Date.class, clientId)
                .toLocalDate();
    }
}
