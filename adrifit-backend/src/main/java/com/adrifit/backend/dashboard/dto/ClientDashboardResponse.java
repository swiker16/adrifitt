package com.adrifit.backend.dashboard.dto;

import com.adrifit.backend.client.dto.ClientResponse;
import com.adrifit.backend.report.dto.WeeklyReportResponse;
import com.adrifit.backend.subscription.dto.SubscriptionResponse;
import com.adrifit.backend.workoutlog.dto.WorkoutLogDtos.WeekDayResponse;
import com.adrifit.backend.workoutlog.dto.WorkoutLogDtos.WorkoutDayResponse;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record ClientDashboardResponse(
        ClientResponse profile,
        long totalReports,
        WeeklyReportResponse latestReport,
        SubscriptionResponse subscription,
        long pendingPayments,
        BigDecimal pendingAmount,
        boolean overduePayments,
        LocalDate nextReviewDate,
        long unreadMessages,
        boolean messagingEnabled,
        boolean pdfExportEnabled,
        long workoutLogsThisWeek,
        long totalWorkoutLogs,
        long totalPhotos,
        String activeWorkoutName,
        String activeDietName,
        boolean hasTestimonial,
        BigDecimal startWeight,
        BigDecimal currentWeight,
        /** Trainer videos / corrections the client has not seen yet. */
        long newVideos,
        /** Monday to Sunday of this week, each with whether the client logged a session that day. */
        List<WeekDayResponse> weekDays,
        /** Sessions a week of the active routine (its days per week, or its number of days); null without one. */
        Integer weeklyTarget,
        /** Days of the active routine not logged this week, the due one first. */
        List<WorkoutDayResponse> remainingDays,
        /** The day of the active diet that is for today, with its totals; null without a diet. */
        DietToday dietToday,
        /**
         * Today is a rest day (not trained yet): by the client's training week, or without one, because
         * today's diet day is a rest one ("Día descanso", "Días OFF").
         */
        boolean restToday,
        /** Date of the next day to train, when the client set its training week; null otherwise. */
        LocalDate nextTrainingOn
) {

    /**
     * Today's day of the diet: the days follow one another from the diet's start date (its assignment
     * date if it has none), back to the first after the last. Macros are null when the day has none.
     */
    public record DietToday(
            Integer dayNumber,
            String dayName,
            int dayCount,
            long mealCount,
            BigDecimal calories,
            BigDecimal protein,
            BigDecimal carbs,
            BigDecimal fat
    ) {
    }
}
