package com.adrifit.backend.diet.domain;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.OrderBy;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Entity
@Table(name = "diet_days")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DietDay {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "diet_id", nullable = false)
    private Diet diet;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(name = "day_number")
    private Integer dayNumber;

    @Column(length = 1000)
    private String notes;

    /** Target of the day (optional): kcal and grams of protein, carbs and fat. */
    @Column(name = "target_kcal")
    private Integer targetKcal;

    @Column(name = "target_protein_g")
    private Integer targetProteinG;

    @Column(name = "target_carbs_g")
    private Integer targetCarbsG;

    @Column(name = "target_fat_g")
    private Integer targetFatG;

    @Column(name = "order_index", nullable = false)
    @Builder.Default
    private Integer orderIndex = 0;

    @Builder.Default
    @OneToMany(mappedBy = "dietDay", cascade = CascadeType.ALL, orphanRemoval = true, fetch = FetchType.LAZY)
    @OrderBy("orderIndex ASC")
    private List<DietMeal> meals = new ArrayList<>();
}
