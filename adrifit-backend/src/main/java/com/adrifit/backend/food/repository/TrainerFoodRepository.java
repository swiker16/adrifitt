package com.adrifit.backend.food.repository;

import com.adrifit.backend.food.domain.TrainerFood;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TrainerFoodRepository extends JpaRepository<TrainerFood, Long> {

    List<TrainerFood> findAllByOrderByNameAscIdAsc();

    /** The correction of a catalog product in the current space (the space filter applies). */
    Optional<TrainerFood> findFirstByReplacesFoodId(Long replacesFoodId);
}
