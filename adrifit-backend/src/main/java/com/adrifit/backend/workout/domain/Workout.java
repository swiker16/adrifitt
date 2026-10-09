package com.adrifit.backend.workout.domain;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import org.hibernate.annotations.Filter;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "sandbox = :sandbox")
@Entity
@Table(name = "workouts")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Workout {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    @Column(length = 2000)
    private String description;

    @Column(length = 500)
    private String objective;

    @Column(name = "days_per_week")
    private Integer daysPerWeek;

    /** Principiante / Intermedio / Avanzado (optional). */
    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private WorkoutLevel level;

    /** How many weeks the plan lasts (optional). */
    @Column(name = "duration_weeks")
    private Integer durationWeeks;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    /**
     * Last save ("Editada hace 2 días"). Auditing sets it whenever the routine row is written; the service
     * also sets it on every save, so a save that only changes exercises counts too.
     */
    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Builder.Default
    @OneToMany(mappedBy = "workout", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @OrderBy("orderIndex ASC")
    private List<WorkoutExercise> exercises = new ArrayList<>();

    /** Created by the test trainer (test space): only he sees it. Set on save. */
    @Column(nullable = false)
    private boolean sandbox;

    @jakarta.persistence.PrePersist
    void markSpace() {
        if (!sandbox) {
            sandbox = com.adrifit.backend.common.space.SpaceContext.testTrainerNow();
        }
    }
}
