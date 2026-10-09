package com.adrifit.backend.supplement.repository;

import com.adrifit.backend.supplement.domain.ClientSupplement;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClientSupplementRepository extends JpaRepository<ClientSupplement, Long> {

    List<ClientSupplement> findByClientIdOrderByOrderIndexAscIdAsc(Long clientId);

    Optional<ClientSupplement> findByIdAndClientId(Long id, Long clientId);

    long countByClientId(Long clientId);
}
