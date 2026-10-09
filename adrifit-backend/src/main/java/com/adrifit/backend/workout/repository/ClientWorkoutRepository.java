package com.adrifit.backend.workout.repository;

import com.adrifit.backend.common.library.AssigneeRow;
import com.adrifit.backend.workout.domain.ClientWorkout;
import com.adrifit.backend.workout.dto.WorkoutClientResponse;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientWorkoutRepository extends JpaRepository<ClientWorkout, Long> {

    Optional<ClientWorkout> findByClientIdAndActiveTrue(Long clientId);

    List<ClientWorkout> findAllByClientIdOrderByAssignedAtDesc(Long clientId);

    List<ClientWorkout> findAllByWorkoutId(Long workoutId);

    List<ClientWorkout> findTop10ByOrderByAssignedAtDesc();

    /**
     * Clients with that routine active, newest assignment first, in one query (names included). Only
     * clients of the routine's own space (besides the space filter of trainer requests).
     */
    @Query("SELECT new com.adrifit.backend.workout.dto.WorkoutClientResponse(c.id, c.firstName, c.lastName, cw.assignedAt) "
            + "FROM ClientWorkout cw JOIN cw.workout w, Client c "
            + "WHERE c.id = cw.clientId AND w.id = :workoutId AND cw.active = TRUE AND c.sandbox = w.sandbox "
            + "ORDER BY cw.assignedAt DESC, c.id DESC")
    List<WorkoutClientResponse> findActiveClientsOfWorkout(@Param("workoutId") Long workoutId);

    /**
     * Every active assignment of one space with the client's name, newest first, in one query: the
     * library groups them by routine (avatars and "8 clientes"). Client and routine of that same space.
     */
    @Query("SELECT new com.adrifit.backend.common.library.AssigneeRow(w.id, c.id, c.firstName, c.lastName) "
            + "FROM ClientWorkout cw JOIN cw.workout w, Client c "
            + "WHERE c.id = cw.clientId AND cw.active = TRUE AND c.sandbox = :sandbox AND w.sandbox = :sandbox "
            + "ORDER BY cw.assignedAt DESC, cw.id DESC")
    List<AssigneeRow> findActiveAssignees(@Param("sandbox") boolean sandbox);
}
