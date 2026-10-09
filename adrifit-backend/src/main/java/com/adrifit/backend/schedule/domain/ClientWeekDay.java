package com.adrifit.backend.schedule.domain;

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
 * One weekday of the client's week: which day of the routine or the diet goes on it ("los lunes,
 * espalda"). {@code dayNumber} null = rest (routine). Only valid for the plan it was set for.
 */
@Entity
@Table(name = "client_week_days")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ClientWeekDay {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Kind kind;

    /** Routine or diet id the week was set for. */
    @Column(name = "plan_id", nullable = false)
    private Long planId;

    /** 1 = Monday … 7 = Sunday. */
    @Column(nullable = false)
    private Integer weekday;

    @Column(name = "day_number")
    private Integer dayNumber;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    public enum Kind {
        WORKOUT,
        DIET
    }
}
