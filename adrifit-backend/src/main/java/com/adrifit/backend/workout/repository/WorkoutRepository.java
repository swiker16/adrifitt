package com.adrifit.backend.workout.repository;

import com.adrifit.backend.workout.domain.Workout;
import java.util.List;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkoutRepository extends JpaRepository<Workout, Long> {

    /** With the exercises in the same query (the library lists every routine with them). */
    @EntityGraph(attributePaths = "exercises")
    List<Workout> findAllByOrderByCreatedAtDesc();

    boolean existsByNameIgnoreCase(String name);
}
