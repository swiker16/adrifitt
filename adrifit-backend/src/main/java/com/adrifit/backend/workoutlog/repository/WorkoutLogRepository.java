package com.adrifit.backend.workoutlog.repository;

import com.adrifit.backend.workoutlog.domain.WorkoutLog;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WorkoutLogRepository extends JpaRepository<WorkoutLog, Long> {

    List<WorkoutLog> findByClientIdOrderByPerformedOnDescIdDesc(Long clientId);

    List<WorkoutLog> findByClientIdOrderByPerformedOnAscIdAsc(Long clientId);

    Optional<WorkoutLog> findByClientIdAndPerformedOnAndDayNumber(Long clientId, LocalDate performedOn, Integer dayNumber);

    Optional<WorkoutLog> findFirstByClientIdAndDayNumberOrderByPerformedOnDescIdDesc(Long clientId, Integer dayNumber);

    long countByClientIdAndPerformedOnBetween(Long clientId, LocalDate from, LocalDate to);

    long countByClientId(Long clientId);

    /** Date, day and routine of the sessions logged between two dates, without their sets. */
    @Query("SELECT l.performedOn AS performedOn, l.dayNumber AS dayNumber, l.workoutId AS workoutId FROM WorkoutLog l "
            + "WHERE l.clientId = :clientId AND l.performedOn BETWEEN :from AND :to")
    List<LoggedDay> findLoggedDays(@Param("clientId") Long clientId, @Param("from") LocalDate from, @Param("to") LocalDate to);

    Optional<WorkoutLog> findFirstByClientIdAndWorkoutIdOrderByPerformedOnDescIdDesc(Long clientId, Long workoutId);

    interface LoggedDay {
        LocalDate getPerformedOn();

        Integer getDayNumber();

        Long getWorkoutId();
    }

    List<WorkoutLog> findTop10ByOrderByCreatedAtDesc();
}
