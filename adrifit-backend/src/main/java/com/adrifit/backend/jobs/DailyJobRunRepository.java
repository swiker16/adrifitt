package com.adrifit.backend.jobs;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DailyJobRunRepository extends JpaRepository<DailyJobRun, Long> {

    /** Latest run a trainer of that space sees: the scheduled ones and the ones launched from his space. */
    Optional<DailyJobRun> findFirstBySandboxIsNullOrSandboxOrderByFinishedAtDescIdDesc(Boolean sandbox);

    Optional<DailyJobRun> findFirstByOrderByFinishedAtDescIdDesc();
}
