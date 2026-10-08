package com.adrifit.backend.food.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.Immutable;

/**
 * A product of the local food catalog (Open Food Facts, ODbL), values per 100 g. Read-only: the rows
 * are loaded by the V17 migration and searched with SQL by FoodCatalog; this mapping documents the
 * table and lets Hibernate validate it.
 */
@Entity
@Immutable
@Table(name = "food_products")
@Getter
@NoArgsConstructor
public class FoodProduct {

    @Id
    private Long id;

    @Column(nullable = false, length = 400)
    private String name;

    @Column(length = 200)
    private String brand;

    /** Chains where it was seen, comma-separated ("Consum, Alcampo"). */
    @Column(length = 200)
    private String supermarket;

    /** Package size as written on it ("500 g"). */
    @Column(length = 200)
    private String quantity;

    @Column(nullable = false, precision = 7, scale = 2)
    private BigDecimal kcal;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal protein;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal carbs;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal fat;

    /** The kcal don't match the macros on the label: shown with a warning, ranked last. */
    @Column(name = "needs_review", nullable = false)
    private boolean needsReview;

    @Column(nullable = false, length = 20)
    private String source;

    @Column(name = "search_text", nullable = false, length = 1000)
    private String searchText;

    @Column(name = "supermarket_keys", length = 400)
    private String supermarketKeys;
}
