package com.adrifit.backend.analysis.repository;

import com.adrifit.backend.analysis.domain.AnalysisStatus;
import com.adrifit.backend.analysis.domain.ClientAnalysis;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientAnalysisRepository extends JpaRepository<ClientAnalysis, Long> {

    List<ClientAnalysis> findByClientIdAndActiveTrueOrderByUploadedAtDesc(Long clientId);

    Optional<ClientAnalysis> findByIdAndClientIdAndActiveTrue(Long id, Long clientId);

    long countByStatusAndActiveTrue(AnalysisStatus status);

    List<ClientAnalysis> findByActiveTrueOrderByUploadedAtDesc();

    List<ClientAnalysis> findByStatusAndActiveTrueOrderByUploadedAtDesc(AnalysisStatus status);

    List<ClientAnalysis> findByClientId(Long clientId);

    /** Name and active plan of these clients in a single query (not one per client). */
    @Query("""
            select c.id as clientId, c.firstName as firstName, c.lastName as lastName, p.name as planName
            from Client c
            left join Subscription s on s.clientId = c.id and s.active = true
            left join s.plan p
            where c.id in :ids
            """)
    List<ClientLabel> findClientLabels(@Param("ids") Collection<Long> ids);
}
