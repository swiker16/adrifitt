package com.adrifit.backend.diet.repository;

import com.adrifit.backend.diet.domain.DietAlternative;
import com.adrifit.backend.diet.domain.DietFood;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.domain.DietMealLog;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DietMealLogRepository extends JpaRepository<DietMealLog, Long> {

    List<DietMealLog> findAllByClientIdAndLogDateOrderByDoneAtAsc(Long clientId, LocalDate logDate);

    List<DietMealLog> findAllByClientIdAndLogDateBetweenOrderByLogDateAscDoneAtAsc(Long clientId, LocalDate from, LocalDate to);

    Optional<DietMealLog> findByClientIdAndLogDateAndDietMealId(Long clientId, LocalDate logDate, Long dietMealId);

    @Modifying
    @Query("DELETE FROM DietMealLog l WHERE l.clientId = :clientId")
    void deleteAllByClient(@Param("clientId") Long clientId);

    // ── The meal / food / alternative, only if it belongs to that diet ─────────────────────────

    @Query("SELECT m FROM DietMeal m JOIN FETCH m.dietDay d WHERE m.id = :mealId AND d.diet.id = :dietId")
    Optional<DietMeal> findMealOfDiet(@Param("mealId") Long mealId, @Param("dietId") Long dietId);

    @Query("SELECT COUNT(m) FROM DietMeal m WHERE m.dietDay.id = :dayId")
    long countMealsOfDay(@Param("dayId") Long dayId);

    @Query("SELECT f FROM DietFood f JOIN f.dietMeal m JOIN m.dietDay d WHERE f.id = :foodId AND d.diet.id = :dietId")
    Optional<DietFood> findFoodOfDiet(@Param("foodId") Long foodId, @Param("dietId") Long dietId);

    @Query("SELECT a FROM DietAlternative a WHERE a.id = :alternativeId AND a.dietFood.id = :foodId")
    Optional<DietAlternative> findAlternativeOfFood(@Param("alternativeId") Long alternativeId, @Param("foodId") Long foodId);
}
