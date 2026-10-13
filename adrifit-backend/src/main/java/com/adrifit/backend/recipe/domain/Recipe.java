package com.adrifit.backend.recipe.domain;

import com.adrifit.backend.common.space.SpaceContext;
import com.adrifit.backend.common.space.SpaceFilterConfig;
import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.Filter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/**
 * A recipe of the trainer's library: ingredients (from the food catalog or written by hand), steps and an
 * optional photo. Diets suggest recipes for each meal ({@code DietMealRecipe}); the client sees them in
 * "Mi dieta".
 */
@Filter(name = SpaceFilterConfig.FILTER, condition = "sandbox = :sandbox")
@Entity
@Table(name = "recipes")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Recipe {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(length = 1000)
    private String description;

    /** Free text ("Desayuno", "Comida", "Snack"...). */
    @Column(length = 50)
    private String category;

    @Column(nullable = false)
    @Builder.Default
    private Integer servings = 1;

    @Column(name = "prep_minutes")
    private Integer prepMinutes;

    /** One step per line. */
    @Column(length = 8000)
    private String steps;

    @Column(name = "photo_key", length = 300)
    private String photoKey;

    @Column(name = "photo_content_type", length = 50)
    private String photoContentType;

    @Builder.Default
    @OneToMany(mappedBy = "recipe", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @OrderBy("orderIndex ASC")
    private List<RecipeIngredient> ingredients = new ArrayList<>();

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
