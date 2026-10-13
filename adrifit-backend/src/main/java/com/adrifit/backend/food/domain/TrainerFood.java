package com.adrifit.backend.food.domain;

import com.adrifit.backend.common.space.SpaceContext;
import com.adrifit.backend.common.space.SpaceFilterConfig;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.Filter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/**
 * A food of the trainer's library, written by hand from its label because it is not in the Open Food
 * Facts catalog ({@link FoodProduct}). Values per 100 g (100 ml for drinks). The diet editor's search
 * finds it next to the catalog products (FoodCatalog).
 */
@Filter(name = SpaceFilterConfig.FILTER, condition = "sandbox = :sandbox")
@Entity
@Table(name = "trainer_foods")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
public class TrainerFood {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(length = 200)
    private String brand;

    /** Where it is bought, comma-separated when several ("Gadis, Froiz"). */
    @Column(length = 200)
    private String supermarket;

    /** Package size as written on it ("500 g"). */
    @Column(length = 100)
    private String quantity;

    @Column(nullable = false, precision = 7, scale = 2)
    private BigDecimal kcal;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal protein;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal carbs;

    @Column(nullable = false, precision = 6, scale = 2)
    private BigDecimal fat;

    /** Weight of one unit (a bar, a slice...), so quantities in "ud" can be converted. */
    @Column(name = "unit_grams", precision = 7, scale = 2)
    private BigDecimal unitGrams;

    /**
     * The Open Food Facts product ({@code food_products.id}) this food corrects: the catalog product is
     * then left out of the inventory and the search of this space. Null for the trainer's own products.
     */
    @Column(name = "replaces_food_id")
    private Long replacesFoodId;

    /** Name + brand + supermarket as FoodSearchTerms.normalize writes them (like the catalog's). */
    @Column(name = "search_text", nullable = false, length = 700)
    private String searchText;

    /** {@code |gadis|froiz|}, for the supermarket filter (like the catalog's). */
    @Column(name = "supermarket_keys", length = 400)
    private String supermarketKeys;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    /** Created by the test trainer (test space): only he sees it. Set on save. */
    @Column(nullable = false)
    private boolean sandbox;

    @PrePersist
    void markSpace() {
        if (!sandbox) {
            sandbox = SpaceContext.testTrainerNow();
        }
    }
}
