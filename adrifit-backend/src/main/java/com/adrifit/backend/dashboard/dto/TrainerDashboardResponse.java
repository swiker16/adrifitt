package com.adrifit.backend.dashboard.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public record TrainerDashboardResponse(
        // ── Métricas ──
        long totalClients,
        long activeClients,
        long totalReports,
        long reviewsPending,
        long reviewsThisWeek,
        long reportsThisWeek,
        long reportsPendingFeedback,
        long newClientsThisMonth,
        long clientsWithoutWorkout,
        long upcomingRenewalsCount,
        long pendingAnalyses,
        long unreadMessages,
        long pendingPaymentsCount,
        BigDecimal pendingPaymentsAmount,
        long overduePaymentsCount,
        long tasksDue,
        /** Client technique videos waiting for a correction. */
        long pendingVideos,
        /** New client requests + answered questionnaires waiting for the trainer. */
        long pendingLeads,
        /** Client reviews waiting for the trainer's approval (hidden from the landing until then). */
        long pendingTestimonials,
        BigDecimal revenueThisMonth,
        BigDecimal monthlyRecurringRevenue,

        // ── Distribución por plan ──
        List<PlanDistribution> clientsPerPlan,

        // ── Secciones accionables ──
        List<PendingReview> pendingReviews,
        List<ReportWithoutFeedback> reportsWithoutFeedback,
        List<ClientWithoutWorkout> clientsWithoutWorkouts,
        List<UpcomingRenewal> upcomingRenewals,

        // ── Actividad reciente ──
        List<ActivityItem> recentActivity,

        // ── Panel "Hoy" ──
        /** Pending payments due this month (overdue ones of this month too): "% cobrado" = revenue / (revenue + this). */
        BigDecimal pendingThisMonthAmount,
        /** Active clients whose check-in was due this week so far, or who sent one this week. */
        long checkInsDueThisWeek,
        /** Of those, the ones that sent it (this week, or one still waiting for feedback). */
        long checkInsSentThisWeek,
        /** All the routines that end (the list brings the first ones). */
        long endingWorkoutsCount,
        List<OverduePayment> overduePayments,
        List<UnreadConversation> unreadConversations,
        List<VideoToReview> videosToReview,
        /** Active routines whose planned weeks end within 7 days (or already ended). */
        List<EndingWorkout> endingWorkouts,
        /** New website requests and answered questionnaires, oldest first. */
        List<LeadToReview> leadsToReview,
        /** Traffic light of clients that may drop out (see TodayPanel), most worrying first. */
        List<AtRiskClient> atRiskClients,
        /**
         * This month (plus the days of this week in the next or previous month): reviews and payments done
         * so far and due from today on.
         */
        List<AgendaItem> weekAgenda
) {

    public record PlanDistribution(Long planId, String planName, long clients) {}

    public record PendingReview(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String planName,
            LocalDate renewalDate,
            LocalDate nextReviewDate,
            long daysSinceLastReview,
            /** Its plan includes the chat (to remind it there). */
            boolean messagingEnabled
    ) {}

    public record ReportWithoutFeedback(
            Long reportId,
            Long clientId,
            String clientFirstName,
            String clientLastName,
            Instant reportDate,
            BigDecimal weight,
            int photoCount,
            /** Against the client's previous check-in; null for the first one. */
            BigDecimal weightChange,
            String comments,
            /** 1 for the client's first check-in, 2 for the second… */
            int checkInNumber
    ) {}

    public record ClientWithoutWorkout(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String planName,
            String lastWorkoutName
    ) {}

    public record UpcomingRenewal(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String planName,
            BigDecimal amount,
            LocalDate renewalDate,
            long daysUntilRenewal
    ) {}

    public record ActivityItem(
            String type,
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String description,
            Instant occurredAt
    ) {}

    public record OverduePayment(
            Long paymentId,
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String concept,
            BigDecimal amount,
            LocalDate dueDate,
            long daysOverdue,
            /** TRANSFER, CARD, BIZUM, CASH or null. */
            String method,
            /** The client said it made the transfer (waiting for the trainer's confirmation). */
            Instant transferNotifiedAt,
            boolean messagingEnabled
    ) {}

    public record UnreadConversation(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            long unreadCount,
            /** The newest unread message (first 160 characters). */
            String lastMessage,
            /** Since when the client has been waiting for an answer. */
            Instant firstUnreadAt
    ) {}

    public record VideoToReview(
            Long videoId,
            Long clientId,
            String clientFirstName,
            String clientLastName,
            String exerciseName,
            String note,
            Instant uploadedAt
    ) {}

    public record EndingWorkout(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            Long workoutId,
            String workoutName,
            int durationWeeks,
            int weeksCompleted,
            LocalDate assignedOn,
            /** Last day of its planned weeks. */
            LocalDate endsOn
    ) {}

    public record LeadToReview(
            Long leadId,
            String firstName,
            String lastName,
            /** NEW or QUESTIONNAIRE_COMPLETED. */
            String status,
            String objective,
            String planName,
            /** Request received or questionnaire answered. */
            Instant receivedAt
    ) {}

    public record AtRiskClient(
            Long clientId,
            String clientFirstName,
            String clientLastName,
            /** HIGH (red) or MEDIUM (amber). */
            String level,
            /** Days since its last logged session (or since it got the routine); null without an active routine. */
            Integer daysWithoutTraining,
            /** Null when it never logged a session. */
            LocalDate lastTrainedOn,
            /** Check-in periods gone by without one (counted from the last one sent, or the start). */
            int missedCheckIns,
            /** Days trained in the last 2 weeks (or since it started, from 7 days on); null when not measured. */
            Integer trainedDays,
            Integer windowDays,
            Integer routineDaysPerWeek,
            boolean overduePayment,
            /** Days trained in each of the last 4 weeks (7-day blocks ending today), oldest first. */
            List<Integer> weeklyTraining,
            boolean messagingEnabled
    ) {}

    public record AgendaItem(
            LocalDate date,
            /** REVIEW, PAYMENT (due that day), REVIEW_DONE, PAYMENT_DONE. */
            String type,
            Long clientId,
            String clientFirstName,
            String clientLastName,
            BigDecimal amount
    ) {}
}
