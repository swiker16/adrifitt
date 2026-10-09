package com.adrifit.backend.schedule.repository;

import com.adrifit.backend.schedule.domain.ClientWeekDay;
import com.adrifit.backend.schedule.domain.ClientWeekDay.Kind;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientWeekDayRepository extends JpaRepository<ClientWeekDay, Long> {

    List<ClientWeekDay> findByClientIdAndKindOrderByWeekday(Long clientId, Kind kind);

    @Modifying
    @Query("DELETE FROM ClientWeekDay w WHERE w.clientId = :clientId AND w.kind = :kind")
    void deleteByClientAndKind(@Param("clientId") Long clientId, @Param("kind") Kind kind);
}
