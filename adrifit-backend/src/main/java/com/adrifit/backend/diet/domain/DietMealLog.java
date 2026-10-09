package com.adrifit.backend.diet.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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
 * A meal of the diet marked as done by the client on a date. The names are kept so the trainer still
 * sees what was eaten after the diet is edited (the editor recreates the meals: the link becomes null).
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "diet_meal_logs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DietMealLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Column(name = "log_date", nullable = false)
    private LocalDate logDate;

    @Column(name = "diet_meal_id")
    private Long dietMealId;

    @Column(name = "meal_name", nullable = false, length = 200)
    private String mealName;

    @Column(name = "day_name", length = 200)
    private String dayName;

    /** Meals of that day of the diet when it was marked. */
    @Column(name = "day_meal_count")
    private Integer dayMealCount;

    @Column(name = "done_at", nullable = false)
    private Instant doneAt;
}
