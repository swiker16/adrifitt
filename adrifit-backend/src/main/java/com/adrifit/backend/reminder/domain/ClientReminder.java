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
import java.util.Arrays;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/**
 * A reminder the client sets for itself ("Desayuno, de lunes a viernes a las 9:00"): a push notification
 * with "Posponer" and "Hecho" on those weekdays at that hour (Spain).
 */
@Entity
@Table(name = "client_reminders")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ClientReminder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private Kind kind;

    @Column(nullable = false, length = 80)
    private String title;

    /** "HH:mm". */
    @Column(name = "remind_time", nullable = false, length = 5)
    private String remindTime;

    /** Weekdays it rings, "1,2,3" (1 = Monday). */
    @Column(nullable = false, length = 20)
    private String weekdays;

    /** MEAL: the meal of the diet ("Hecho" marks it as eaten). */
    @Column(name = "meal_name", length = 200)
    private String mealName;

    /** SUPPLEMENT: which one. */
    @Column(name = "supplement_id")
    private Long supplementId;

    @Column(nullable = false)
    @Builder.Default
    private boolean enabled = true;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    public List<Integer> weekdayList() {
        if (weekdays == null || weekdays.isBlank()) {
            return List.of();
        }
        return Arrays.stream(weekdays.split(",")).map(String::trim).filter(s -> !s.isEmpty()).map(Integer::valueOf).toList();
    }

    public enum Kind {
        MEAL,
        SUPPLEMENT,
        OTHER
    }
}
