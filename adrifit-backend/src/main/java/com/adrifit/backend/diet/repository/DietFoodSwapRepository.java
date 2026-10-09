package com.adrifit.backend.diet.repository;

import com.adrifit.backend.diet.domain.DietFoodSwap;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DietFoodSwapRepository extends JpaRepository<DietFoodSwap, Long> {

    List<DietFoodSwap> findAllByClientIdAndLogDateOrderByIdAsc(Long clientId, LocalDate logDate);

    List<DietFoodSwap> findAllByClientIdAndLogDateBetweenOrderByLogDateAscIdAsc(Long clientId, LocalDate from, LocalDate to);

    Optional<DietFoodSwap> findByClientIdAndLogDateAndDietFoodId(Long clientId, LocalDate logDate, Long dietFoodId);

    @Modifying
    @Query("DELETE FROM DietFoodSwap s WHERE s.clientId = :clientId")
    void deleteAllByClient(@Param("clientId") Long clientId);
}
