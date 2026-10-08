package db.migration;

import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * V22 · One charge per subscription and period: a unique index on payments (subscription_id,
 * period_start), so two runs of the daily job can never charge the same renewal twice (manual
 * charges have no subscription and are not affected).
 *
 * <p>If the database already has duplicated charges the index can't be created: nothing is deleted,
 * the pairs are logged and the index is skipped (the job lock and the duplicate check of
 * PaymentService still apply). Once they are cleaned up by hand, create it with
 * {@value #CREATE_INDEX}.
 */
public class V22__unique_payment_per_subscription_period extends BaseJavaMigration {

    private static final Logger log = LoggerFactory.getLogger(V22__unique_payment_per_subscription_period.class);

    static final String INDEX = "ux_payments_subscription_period";
    static final String CREATE_INDEX = "CREATE UNIQUE INDEX IF NOT EXISTS " + INDEX
            + " ON payments (subscription_id, period_start)";

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        List<String> duplicated = new ArrayList<>();
        try (Statement st = c.createStatement();
             ResultSet rs = st.executeQuery("SELECT subscription_id, period_start, COUNT(*) FROM payments "
                     + "WHERE subscription_id IS NOT NULL AND period_start IS NOT NULL "
                     + "GROUP BY subscription_id, period_start HAVING COUNT(*) > 1 ORDER BY subscription_id, period_start")) {
            while (rs.next()) {
                duplicated.add("subscription " + rs.getLong(1) + " / " + rs.getDate(2) + " (" + rs.getLong(3) + " charges)");
            }
        }
        if (!duplicated.isEmpty()) {
            log.warn("Payments: {} subscription period(s) already have more than one charge, so the unique index {} was NOT "
                    + "created and nothing was changed: {}. Review those charges and then run: {}",
                    duplicated.size(), INDEX, duplicated, CREATE_INDEX);
            return;
        }
        try (Statement st = c.createStatement()) {
            st.execute(CREATE_INDEX);
        }
    }
}
