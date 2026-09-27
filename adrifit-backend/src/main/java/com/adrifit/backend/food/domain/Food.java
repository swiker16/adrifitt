package com.adrifit.backend.food.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/** Food of the macro catalog. Nutrients are per 100 g (100 ml for drinks). */
@Entity
@Table(name = "foods")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Food {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String name;

    /** Lower case without accents, used to search and to match diet foods by name. */
    @Column(name = "search_name", nullable = false, length = 200)
    private String searchName;

    @Column(length = 120)
    private String brand;

    @Column(length = 60)
    private String category;

    @Column(nullable = false, precision = 7, scale = 2)
    private BigDecimal kcal;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal protein;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal carbs;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal fat;

    @Column(precision = 6, scale = 2)
    private BigDecimal fiber;

    /** Grams of one unit ("ud", "cáps"...), when the food is counted in units. */
    @Column(name = "unit_grams", precision = 7, scale = 2)
    private BigDecimal unitGrams;

    @Column(length = 32)
    private String barcode;

    /** Id in the external database it was imported from (USDA fdcId, Open Food Facts barcode). */
    @Column(name = "external_id", length = 40)
    private String externalId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private FoodSource source;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
