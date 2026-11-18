package com.adrifit.backend.video.repository;

import com.adrifit.backend.video.domain.ExerciseVideo;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface ExerciseVideoRepository extends JpaRepository<ExerciseVideo, Long> {

    List<ExerciseVideo> findAllByOrderByExerciseNameAsc();

    Optional<ExerciseVideo> findBySandboxAndExerciseKey(boolean sandbox, String exerciseKey);

    /**
     * Videos of some exercises in one space. The space is explicit (not the Hibernate filter): client
     * requests are not filtered and must only see the videos of their own space.
     */
    @Query("SELECT v FROM ExerciseVideo v WHERE v.sandbox = :sandbox AND v.exerciseKey IN :keys")
    List<ExerciseVideo> findInSpace(boolean sandbox, Collection<String> keys);
}
