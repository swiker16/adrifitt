package com.adrifit.backend.dashboard.dto;

import com.adrifit.backend.dashboard.dto.TrainerDashboardResponse.AtRiskClient;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/**
 * One row of the trainer's client list (mockup 20, GET /api/clients/overview): plan, payments, training,
 * routine, next review, adherence and risk of a client. The client's own data comes from GET /api/clients.
 */
public record ClientOverviewItem(
        Long clientId,
        /** ACTIVE or PAUSED (its current subscription); null without one. */
        String subscriptionStatus,
        String planName,
        /** MONTHLY, QUARTERLY… of the current subscription. */
        String billingPeriod,
        /** What it pays each period (its special price when it has one). */
        BigDecimal price,
        boolean messagingEnabled,
        /** Due date of its oldest pending payment already overdue; null when it owes nothing. */
        LocalDate overdueSince,
        /**
         * False while it hasn't used its account: an activation link not used yet (accepted request) or the
         * temporary password not changed yet, with no session or check-in sent.
         */
        boolean accountActivated,
        LocalDate lastTrainedOn,
        /** Days trained in each of the last 4 weeks (7-day blocks ending today), oldest first. */
        List<Integer> weeklyTraining,
        /** Days per week of its active routine; null without one. */
        Integer routineDaysPerWeek,
        String routineName,
        /** Last day of its active routine (assigned + durationWeeks); null without a duration. */
        LocalDate routineEndsOn,
        /** Nothing to follow: no active routine, or the active one already ended. */
        boolean withoutRoutine,
        /** Since when it has no routine (the day after the last one ended); null when it never had one. */
        LocalDate withoutRoutineSince,
        /** Same rules as the "Hoy" panel; null when it is not at risk (or has no active subscription). */
        AtRiskClient risk,
        /** Review schedule (active subscriptions only). */
        LocalDate nextReviewDate,
        /** OVERDUE, DUE_SOON or UPCOMING. */
        String reviewState,
        Integer reviewFrequencyDays,
        /** Its latest check-in still waiting for feedback. */
        Instant pendingReportAt,
        int reportCount,
        /**
         * Check-in periods with at least one check-in since it started (the client's file, mockup 06); the
         * current period counts only once sent. Null when no period is due yet.
         */
        Integer adherencePct,
        Integer adherenceDone,
        Integer adherenceTotal
) {
}
