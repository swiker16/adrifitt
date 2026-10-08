package com.adrifit.backend.subscription.service;

import com.adrifit.backend.plan.domain.BillingPeriod;
import java.time.LocalDate;

/**
 * Billing periods of a subscription. Period {@code n} starts on {@code anchor + n × period}, always
 * counted from the anchor (the start date, or the day it was reactivated) and never by adding months
 * to the previous renewal, so the day of the month doesn't drift: an anchor on 31 Jan renews on
 * 28 Feb (29 in leap years), 31 Mar, 30 Apr, 31 May…
 */
public final class BillingCalendar {

    private BillingCalendar() {
    }

    /** Start of period {@code n} (0 = the anchor itself). */
    public static LocalDate periodStart(LocalDate anchor, BillingPeriod period, long n) {
        return anchor.plusMonths(n * period.months());
    }

    /** First period start strictly after {@code date} (the renewal that follows it). */
    public static LocalDate nextRenewalAfter(LocalDate anchor, BillingPeriod period, LocalDate date) {
        long n = Math.max(0, monthsBetween(anchor, date) / period.months());
        LocalDate next = periodStart(anchor, period, n);
        while (!next.isAfter(date)) {
            next = periodStart(anchor, period, ++n);
        }
        return next;
    }

    /** {@code date} is one of the period starts of the anchor's schedule. */
    public static boolean isOnSchedule(LocalDate anchor, BillingPeriod period, LocalDate date) {
        long months = monthsBetween(anchor, date);
        return months >= 0 && months % period.months() == 0 && anchor.plusMonths(months).equals(date);
    }

    /** Calendar months from the anchor's month to the date's month (days ignored). */
    private static long monthsBetween(LocalDate anchor, LocalDate date) {
        return (date.getYear() * 12L + date.getMonthValue()) - (anchor.getYear() * 12L + anchor.getMonthValue());
    }
}
