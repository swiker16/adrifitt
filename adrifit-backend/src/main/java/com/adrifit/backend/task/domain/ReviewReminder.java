package com.adrifit.backend.task.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.Filter;

/**
 * A reminder to send the check-in that the trainer sent to a client ("Recordar" in Seguimientos).
 * Kept for "Recordado hoy" and for the limit of one reminder per client and day ({@code remindDay},
 * date in Spain).
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER,
        condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "review_reminders")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ReviewReminder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Column(name = "sent_at", nullable = false)
    private Instant sentAt;

    @Column(name = "remind_day", nullable = false)
    private LocalDate remindDay;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Channel channel;

    public enum Channel {
        /** Push notification only (the client has no e-mail). */
        PUSH,
        /** Push notification and the REVIEW_REMINDER e-mail. */
        PUSH_EMAIL
    }
}
