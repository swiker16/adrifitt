package com.adrifit.backend.payment.domain;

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
 * A reminder about a charge that reached the client: automatic (daily job) or sent by the trainer.
 * Kept for the history of the charge ("Aviso automático ayer") and for the limit of one manual
 * reminder per charge and day ({@code remindDay}, date in Spain).
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER,
        condition = "payment_id IN (SELECT sp.id FROM payments sp JOIN clients sc ON sc.id = sp.client_id WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "payment_reminders")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PaymentReminder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "payment_id", nullable = false)
    private Long paymentId;

    @Column(name = "sent_at", nullable = false)
    private Instant sentAt;

    @Column(name = "remind_day", nullable = false)
    private LocalDate remindDay;

    /** true: daily job; false: the trainer pressed "Recordar". */
    @Column(nullable = false)
    private boolean automatic;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Channel channel;

    /** What the client read, without the emoji (e.g. "Hoy vence tu pago"). */
    @Column(nullable = false, length = 200)
    private String title;

    public enum Channel {
        /** Push notification only (automatic reminders, or a client without e-mail). */
        PUSH,
        /** Push notification and the PAYMENT_DUE e-mail. */
        PUSH_EMAIL
    }
}
