package com.adrifit.backend.subscription;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.plan.domain.BillingPeriod;
import com.adrifit.backend.subscription.service.BillingCalendar;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/** Renewal dates are counted from the anchor (start date), so month ends never drift. */
class BillingCalendarTest {

    private static LocalDate d(String iso) {
        return LocalDate.parse(iso);
    }

    /** The renewals a subscription goes through, each one computed from the previous renewal date. */
    private static List<LocalDate> renewals(LocalDate anchor, BillingPeriod period, int count) {
        List<LocalDate> dates = new ArrayList<>();
        LocalDate current = anchor;
        for (int i = 0; i < count; i++) {
            current = BillingCalendar.nextRenewalAfter(anchor, period, current);
            dates.add(current);
        }
        return dates;
    }

    @Test
    void monthly_fromThe31st_keepsTheEndOfEachMonth() {
        assertThat(renewals(d("2026-01-31"), BillingPeriod.MONTHLY, 6)).containsExactly(
                d("2026-02-28"), d("2026-03-31"), d("2026-04-30"), d("2026-05-31"), d("2026-06-30"), d("2026-07-31"));
        // What adding a month to the previous renewal did: stuck on the 28th from February on.
        assertThat(d("2026-01-31").plusMonths(1).plusMonths(1)).isEqualTo(d("2026-03-28"));
    }

    @Test
    void monthly_leapYear_februaryHas29Days() {
        assertThat(renewals(d("2028-01-31"), BillingPeriod.MONTHLY, 3))
                .containsExactly(d("2028-02-29"), d("2028-03-31"), d("2028-04-30"));
        assertThat(renewals(d("2028-01-30"), BillingPeriod.MONTHLY, 2)).containsExactly(d("2028-02-29"), d("2028-03-30"));
        assertThat(renewals(d("2027-01-29"), BillingPeriod.MONTHLY, 2)).containsExactly(d("2027-02-28"), d("2027-03-29"));
    }

    @Test
    void annual_fromLeapDay_isThe28thUntilTheNextLeapYear() {
        assertThat(renewals(d("2028-02-29"), BillingPeriod.ANNUAL, 4))
                .containsExactly(d("2029-02-28"), d("2030-02-28"), d("2031-02-28"), d("2032-02-29"));
    }

    @Test
    void quarterlyAndSemiannual_fromMonthEnds() {
        assertThat(renewals(d("2025-11-30"), BillingPeriod.QUARTERLY, 4))
                .containsExactly(d("2026-02-28"), d("2026-05-30"), d("2026-08-30"), d("2026-11-30"));
        assertThat(renewals(d("2026-08-31"), BillingPeriod.SEMIANNUAL, 3))
                .containsExactly(d("2027-02-28"), d("2027-08-31"), d("2028-02-29"));
    }

    @Test
    void periodStart_isCountedFromTheAnchor() {
        LocalDate anchor = d("2026-01-31");
        assertThat(BillingCalendar.periodStart(anchor, BillingPeriod.MONTHLY, 0)).isEqualTo(anchor);
        assertThat(BillingCalendar.periodStart(anchor, BillingPeriod.MONTHLY, 1)).isEqualTo(d("2026-02-28"));
        assertThat(BillingCalendar.periodStart(anchor, BillingPeriod.MONTHLY, 13)).isEqualTo(d("2027-02-28"));
        assertThat(BillingCalendar.periodStart(anchor, BillingPeriod.QUARTERLY, 2)).isEqualTo(d("2026-07-31"));
    }

    @Test
    void nextRenewalAfter_anyDate_isTheFirstPeriodStartAfterIt() {
        LocalDate anchor = d("2026-01-05");
        assertThat(BillingCalendar.nextRenewalAfter(anchor, BillingPeriod.MONTHLY, d("2026-03-03"))).isEqualTo(d("2026-03-05"));
        assertThat(BillingCalendar.nextRenewalAfter(anchor, BillingPeriod.MONTHLY, d("2026-03-05"))).isEqualTo(d("2026-04-05"));
        assertThat(BillingCalendar.nextRenewalAfter(anchor, BillingPeriod.MONTHLY, d("2025-12-20"))).isEqualTo(d("2026-01-05"));
        assertThat(BillingCalendar.nextRenewalAfter(anchor, BillingPeriod.ANNUAL, d("2026-06-01"))).isEqualTo(d("2027-01-05"));
    }

    @Test
    void isOnSchedule() {
        LocalDate anchor = d("2026-01-31");
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.MONTHLY, anchor)).isTrue();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.MONTHLY, d("2026-02-28"))).isTrue();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.MONTHLY, d("2026-03-31"))).isTrue();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.MONTHLY, d("2026-03-28"))).as("drifted").isFalse();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.MONTHLY, d("2025-12-31"))).as("before the anchor").isFalse();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.QUARTERLY, d("2026-04-30"))).isTrue();
        assertThat(BillingCalendar.isOnSchedule(anchor, BillingPeriod.QUARTERLY, d("2026-03-31"))).isFalse();
    }
}
