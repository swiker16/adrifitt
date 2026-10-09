package com.adrifit.backend.diet.repository;

import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.dto.DietDayTotals;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientDietRepository extends JpaRepository<ClientDiet, Long> {

    Optional<ClientDiet> findByClient_IdAndActiveTrue(Long clientId);

    List<ClientDiet> findAllByClient_IdOrderByAssignedAtDesc(Long clientId);

    boolean existsByDiet_IdAndActiveTrue(Long dietId);

    boolean existsByDiet_Id(Long dietId);

    /** Totals of every day of a diet, in the order the client sees them (one query, nothing else loaded). */
    @Query("""
            SELECT new com.adrifit.backend.diet.dto.DietDayTotals(d.dayNumber, d.name, COUNT(DISTINCT m.id),
                   SUM(f.calories), SUM(f.proteinGrams), SUM(f.carbsGrams), SUM(f.fatGrams))
            FROM DietDay d LEFT JOIN d.meals m LEFT JOIN m.foods f
            WHERE d.diet.id = :dietId
            GROUP BY d.id, d.dayNumber, d.name, d.orderIndex
            ORDER BY d.orderIndex, d.id
            """)
    List<DietDayTotals> dayTotals(@Param("dietId") Long dietId);
}
