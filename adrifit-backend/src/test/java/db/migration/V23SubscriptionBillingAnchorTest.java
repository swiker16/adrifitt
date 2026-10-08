package db.migration;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import org.junit.jupiter.api.Test;

/** V23 keeps every existing renewal date: the anchor is the start date only when the renewal is on its schedule. */
class V23SubscriptionBillingAnchorTest {

    private static LocalDate d(String iso) {
        return LocalDate.parse(iso);
    }

    @Test
    void renewalOnTheStartSchedule_anchorIsTheStartDate() {
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-31"), d("2026-02-28"), "MONTHLY")).isEqualTo(d("2026-01-31"));
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-31"), d("2026-04-30"), "QUARTERLY")).isEqualTo(d("2026-01-31"));
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2028-02-29"), d("2029-02-28"), "ANNUAL")).isEqualTo(d("2028-02-29"));
    }

    @Test
    void driftedOrReactivated_anchorIsTheRenewalDate() {
        // 31 Jan + 1 month + 1 month (the old rule) = 28 Mar.
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-31"), d("2026-03-28"), "MONTHLY")).isEqualTo(d("2026-03-28"));
        // Reactivated by the trainer on 20 May after its renewal date had passed.
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-05"), d("2026-05-20"), "MONTHLY")).isEqualTo(d("2026-05-20"));
    }

    @Test
    void unknownBillingPeriod_isTreatedAsMonthly() {
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-10"), d("2026-02-10"), null)).isEqualTo(d("2026-01-10"));
        assertThat(V23__subscription_billing_anchor.anchorOf(d("2026-01-10"), d("2026-02-10"), "WEEKLY")).isEqualTo(d("2026-01-10"));
    }
}
