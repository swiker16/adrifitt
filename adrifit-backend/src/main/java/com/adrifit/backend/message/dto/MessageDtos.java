package com.adrifit.backend.message.dto;

import com.adrifit.backend.user.domain.Role;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;

public final class MessageDtos {

    private MessageDtos() {
    }

    public record MessageResponse(
            Long id,
            Long clientId,
            Role senderRole,
            String content,
            Instant createdAt,
            Instant readAt
    ) {
    }

    public record SendMessageRequest(
            @NotBlank(message = "El mensaje no puede estar vacío")
            @Size(max = 4000, message = "El mensaje es demasiado largo")
            String content
    ) {
    }

    /**
     * Client view of its conversation. {@code enabled} = its plan includes messaging. The trainer is
     * "en línea" while he has the app open; otherwise {@code trainerLastSeenAt} says since when (null
     * when unknown).
     */
    public record MyConversationResponse(
            boolean enabled,
            String planName,
            List<MessageResponse> messages,
            boolean trainerOnline,
            Instant trainerLastSeenAt
    ) {
    }

    /** Trainer inbox row. */
    public record ConversationSummary(
            Long clientId,
            String clientName,
            String photoBase64,
            String planName,
            boolean messagingEnabled,
            boolean prioritySupport,
            String lastMessage,
            Role lastMessageFrom,
            Instant lastMessageAt,
            long unreadCount,
            boolean online,
            Instant lastSeenAt
    ) {
    }

    public record ConversationResponse(
            Long clientId,
            String clientName,
            boolean messagingEnabled,
            String planName,
            List<MessageResponse> messages,
            boolean clientOnline,
            Instant clientLastSeenAt
    ) {
    }

    /**
     * "Escribiendo…": {@code clientId} is required from the trainer (ignored from a client);
     * {@code typing=false} when the text was deleted without sending (default true).
     */
    public record TypingRequest(Long clientId, Boolean typing) {
    }

    /** Single-use ticket to open {@code GET /api/messages/stream?ticket=…} (EventSource can't send headers). */
    public record StreamTicketResponse(String ticket, Instant expiresAt) {
    }

    public record UnreadCountResponse(long unread) {
    }

    /**
     * Side panel of the trainer's chat: what he needs to answer without opening the client's file.
     * <ul>
     *   <li>Plan of the current subscription (also while paused: see {@code subscriptionStatus}) and the
     *       amount of each billing period.</li>
     *   <li>Last logged workout (day name, or the routine's name when the day has none).</li>
     *   <li>Adherence: % of weeks with a check-in over the last 8 weeks (Monday to Sunday) since the
     *       client joined (or since his first check-in, when it is older); the current week only counts
     *       once it has one. Null while there is no week to count.</li>
     *   <li>Next review of the schedule (only with an ACTIVE subscription).</li>
     *   <li>Latest check-in, with the weight change since the one before.</li>
     *   <li>Current routine and diet (for the shortcuts) and the trainer's private note.</li>
     * </ul>
     */
    public record ClientContextResponse(
            Long clientId,
            String planName,
            java.math.BigDecimal price,
            com.adrifit.backend.plan.domain.BillingPeriod billingPeriod,
            com.adrifit.backend.subscription.domain.SubscriptionStatus subscriptionStatus,
            java.time.LocalDate lastWorkoutOn,
            String lastWorkoutName,
            Integer adherencePercent,
            int adherenceWeeks,
            int reportedWeeks,
            java.time.LocalDate nextReviewDate,
            com.adrifit.backend.task.dto.TaskDtos.ReviewState reviewState,
            LastReportSummary lastReport,
            Long workoutId,
            String workoutName,
            Long dietId,
            String dietName,
            String notes
    ) {
    }

    /** {@code weightChange}: against the check-in before (null when it is the first). */
    public record LastReportSummary(
            Long id,
            Instant createdAt,
            java.math.BigDecimal weight,
            java.math.BigDecimal weightChange,
            String comments,
            com.adrifit.backend.report.domain.ReportStatus status
    ) {
    }
}
