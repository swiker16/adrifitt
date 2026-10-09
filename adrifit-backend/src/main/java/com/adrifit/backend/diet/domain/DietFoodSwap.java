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
 * A food of the diet swapped by the client for one of its alternatives, only on that date (the next day
 * the original is back). The names are kept for when the diet is edited and the links become null.
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "diet_food_swaps")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DietFoodSwap {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Column(name = "log_date", nullable = false)
    private LocalDate logDate;

    @Column(name = "diet_food_id")
    private Long dietFoodId;

    @Column(name = "diet_alternative_id")
    private Long dietAlternativeId;

    @Column(name = "food_name", nullable = false, length = 200)
    private String foodName;

    @Column(name = "alternative_name", nullable = false, length = 200)
    private String alternativeName;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
}
