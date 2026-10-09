package com.adrifit.backend.message.stream;

import com.adrifit.backend.message.dto.MessageDtos.MessageResponse;
import com.adrifit.backend.user.domain.Role;
import java.time.Instant;
import java.util.List;

/**
 * What travels through the message stream ({@code GET /api/messages/stream}). Each SSE event has a
 * name and a JSON body:
 * <ul>
 *   <li>{@code ready}: the stream is open ({@link Ready}); the app reloads the conversation, in case
 *   something arrived while it was reconnecting.</li>
 *   <li>{@code message}: a new message of the conversation (a {@link MessageResponse}), also for the
 *   sender's other devices.</li>
 *   <li>{@code read}: {@link Read} — the messages of the other side were read.</li>
 *   <li>{@code typing}: {@link Typing} — the other side is writing (or stopped). Not stored.</li>
 *   <li>{@code presence}: {@link Presence} — the other side connected or left.</li>
 *   <li>{@code ping}: every 10 seconds, so the app knows the stream is still alive.</li>
 * </ul>
 */
public final class ChatEvents {

    private ChatEvents() {
    }

    /** Published by MessageService when a message is saved; sent after the transaction commits. */
    public record MessageSaved(MessageResponse message) {
    }

    /** Published by MessageService when one side reads the other's messages. */
    public record MessagesRead(Long clientId, Role by, Instant readAt) {
    }

    // ── payloads ────────────────────────────────────────────────────────────

    /**
     * First event. For a client: whether his trainer is connected. For a trainer: his clients connected
     * right now.
     */
    public record Ready(boolean trainerOnline, List<Long> onlineClientIds) {
    }

    /** {@code by} read every message the other side had sent in the conversation of {@code clientId}. */
    public record Read(Long clientId, Role by, Instant readAt) {
    }

    /** {@code role} is writing in the conversation of {@code clientId} ({@code typing=false}: stopped). */
    public record Typing(Long clientId, Role role, boolean typing) {
    }

    /**
     * The trainer ({@code role=TRAINER}, no clientId) or a client connected or left. {@code lastSeenAt}
     * is when he left (null while online).
     */
    public record Presence(Role role, Long clientId, boolean online, Instant lastSeenAt) {
    }
}
