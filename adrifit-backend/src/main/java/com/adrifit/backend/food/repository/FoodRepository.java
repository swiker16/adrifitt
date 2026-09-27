package com.adrifit.backend.food.repository;

import com.adrifit.backend.food.domain.Food;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface FoodRepository extends JpaRepository<Food, Long> {

    /** Prefix matches first, then the trainer's own foods before the reference / imported ones. */
    @Query("""
            SELECT f FROM Food f WHERE f.searchName LIKE CONCAT('%', :q, '%')
            ORDER BY CASE WHEN f.searchName LIKE CONCAT(:q, '%') THEN 0 ELSE 1 END,
                     CASE f.source WHEN com.adrifit.backend.food.domain.FoodSource.CUSTOM THEN 0
                                   WHEN com.adrifit.backend.food.domain.FoodSource.REFERENCE THEN 1
                                   WHEN com.adrifit.backend.food.domain.FoodSource.USDA THEN 2 ELSE 3 END,
                     LENGTH(f.searchName), f.name""")
    List<Food> search(String q, Pageable pageable);

    List<Food> findAllByOrderByCategoryAscNameAsc();

    List<Food> findBySearchNameIn(Collection<String> searchNames);

    Optional<Food> findByBarcode(String barcode);

    Optional<Food> findBySourceAndExternalId(com.adrifit.backend.food.domain.FoodSource source, String externalId);

    boolean existsBySearchNameAndBrandIgnoreCaseAndIdNot(String searchName, String brand, Long id);

    boolean existsBySearchNameAndBrandIsNullAndIdNot(String searchName, Long id);
}
