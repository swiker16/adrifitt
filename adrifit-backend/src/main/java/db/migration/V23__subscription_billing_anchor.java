package db.migration;

import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.subscription.service.BillingCalendar;
import java.sql.Connection;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.Map;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * V23 · subscriptions.billing_anchor_date: the day billing periods are counted from (BillingCalendar),
 * so renewals no longer drift at month ends (31 Jan → 28 Feb → 28 Mar…).
 *
 * <p>Existing rows keep their current renewal date. The anchor is the start date when the renewal date
 * is on its schedule; otherwise (already drifted, or reset when the trainer reactivated it) it is the
 * renewal date itself, so the next periods keep the day they have today. Done in Java so PostgreSQL
 * and H2 apply the very same rule.
 */
public class V23__subscription_billing_anchor extends BaseJavaMigration {

    private static final Logger log = LoggerFactory.getLogger(V23__subscription_billing_anchor.class);

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        try (Statement st = c.createStatement()) {
            st.execute("ALTER TABLE subscriptions ADD COLUMN billing_anchor_date DATE");
        }
        Map<Long, LocalDate> anchors = new LinkedHashMap<>();
        int fromRenewal = 0;
        try (Statement st = c.createStatement();
             ResultSet rs = st.executeQuery("SELECT id, start_date, renewal_date, billing_period FROM subscriptions")) {
            while (rs.next()) {
                LocalDate anchor = anchorOf(rs.getDate(2).toLocalDate(), rs.getDate(3).toLocalDate(), rs.getString(4));
                if (!anchor.equals(rs.getDate(2).toLocalDate())) {
                    fromRenewal++;
                }
                anchors.put(rs.getLong(1), anchor);
            }
        }
        if (!anchors.isEmpty()) {
            try (PreparedStatement update = c.prepareStatement("UPDATE subscriptions SET billing_anchor_date = ? WHERE id = ?")) {
                for (Map.Entry<Long, LocalDate> e : anchors.entrySet()) {
                    update.setDate(1, Date.valueOf(e.getValue()));
                    update.setLong(2, e.getKey());
                    update.addBatch();
                }
                update.executeBatch();
            }
        }
        try (Statement st = c.createStatement()) {
            st.execute("ALTER TABLE subscriptions ALTER COLUMN billing_anchor_date SET NOT NULL");
        }
        if (fromRenewal > 0) {
            log.info("Subscriptions: {} of {} keep the day of their current renewal date as billing anchor "
                    + "(it was not on the schedule of their start date)", fromRenewal, anchors.size());
        }
    }

    /** Start date if the current renewal date is one of its period starts, else the renewal date. */
    static LocalDate anchorOf(LocalDate startDate, LocalDate renewalDate, String billingPeriod) {
        BillingPeriod period;
        try {
            period = BillingPeriod.valueOf(billingPeriod);
        } catch (IllegalArgumentException | NullPointerException e) {
            period = BillingPeriod.MONTHLY;
        }
        return BillingCalendar.isOnSchedule(startDate, period, renewalDate) ? startDate : renewalDate;
    }
}
