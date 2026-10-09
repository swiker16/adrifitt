package com.adrifit.backend.reminder.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * One time a reminder is due ({@code slotAt}: that day at its hour). PENDING until sent at {@code dueAt}
 * ("Posponer" puts it back to PENDING a bit later), SENT, or DONE after "Hecho".
 */
@Entity
@Table(name = "reminder_deliveries")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ReminderDelivery {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "reminder_id", nullable = false)
    private Long reminderId;

    @Column(name = "slot_at", nullable = false)
    private Instant slotAt;

    @Column(name = "due_at", nullable = false)
    private Instant dueAt;

    @Column(name = "sent_at")
    private Instant sentAt;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Status status;

    /** Hash of the token in the buttons of the last notification sent. */
    @Column(name = "token_hash", length = 64)
    private String tokenHash;

    @Column(nullable = false)
    @Builder.Default
    private Integer snoozes = 0;

    public enum Status {
        PENDING,
        SENT,
        DONE
    }
}
