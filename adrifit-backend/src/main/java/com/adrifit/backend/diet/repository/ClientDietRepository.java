package com.adrifit.backend.diet.repository;

import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.dto.ActiveDietAssignmentResponse;
import com.adrifit.backend.diet.dto.DietClientResponse;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientDietRepository extends JpaRepository<ClientDiet, Long> {

    Optional<ClientDiet> findByClient_IdAndActiveTrue(Long clientId);

    List<ClientDiet> findAllByClient_IdOrderByAssignedAtDesc(Long clientId);

    boolean existsByDiet_IdAndActiveTrue(Long dietId);

    boolean existsByDiet_Id(Long dietId);

    /**
     * Clients with that diet active, newest assignment first, in one query (names included). Only clients
     * of the diet's own space (besides the space filter of trainer requests).
     */
    @Query("SELECT new com.adrifit.backend.diet.dto.DietClientResponse(c.id, c.firstName, c.lastName, cd.startDate, cd.assignedAt) "
            + "FROM ClientDiet cd JOIN cd.client c JOIN cd.diet d "
            + "WHERE d.id = :dietId AND cd.active = TRUE AND c.sandbox = d.sandbox "
            + "ORDER BY cd.assignedAt DESC, c.id DESC")
    List<DietClientResponse> findActiveClientsOfDiet(@Param("dietId") Long dietId);

    /** The active diet of every client of one space (id and name only), in one query. */
    @Query("SELECT new com.adrifit.backend.diet.dto.ActiveDietAssignmentResponse(c.id, d.id, d.name, cd.startDate) "
            + "FROM ClientDiet cd JOIN cd.client c JOIN cd.diet d "
            + "WHERE cd.active = TRUE AND c.sandbox = :sandbox AND d.sandbox = :sandbox "
            + "ORDER BY c.id, cd.assignedAt DESC")
    List<ActiveDietAssignmentResponse> findActiveAssignments(@Param("sandbox") boolean sandbox);
}
