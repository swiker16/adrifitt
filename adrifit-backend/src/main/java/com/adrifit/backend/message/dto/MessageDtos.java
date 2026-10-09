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
}
