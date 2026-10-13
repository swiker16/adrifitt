package com.adrifit.backend.food.repository;

import com.adrifit.backend.food.domain.TrainerFood;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TrainerFoodRepository extends JpaRepository<TrainerFood, Long> {

    List<TrainerFood> findAllByOrderByNameAscIdAsc();
}
