package com.adrifit.backend.lead.repository;

import com.adrifit.backend.lead.domain.Lead;
import com.adrifit.backend.lead.domain.LeadStatus;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LeadRepository extends JpaRepository<Lead, Long> {

    /** Requests waiting to answer that questionnaire (a template in use can't be deleted). */
    boolean existsByQuestionnaireTemplateAndStatus(String template, com.adrifit.backend.lead.domain.LeadStatus status);

    List<Lead> findAllByOrderByCreatedAtDesc();

    List<Lead> findByStatusOrderByCreatedAtDesc(LeadStatus status);

    long countByStatus(LeadStatus status);

    /** Requests from the website (not the questionnaires of clients created by hand). */
    List<Lead> findAllByForClientFalseOrderByCreatedAtDesc();

    List<Lead> findByStatusAndForClientFalseOrderByCreatedAtDesc(LeadStatus status);

    long countByStatusAndForClientFalse(LeadStatus status);

    Optional<Lead> findByQuestionnaireTokenHash(String questionnaireTokenHash);

    boolean existsByEmailIgnoreCaseAndStatusIn(String email, Collection<LeadStatus> statuses);

    /** Open real request with that e-mail (requests made while testing don't count). */
    boolean existsByEmailIgnoreCaseAndStatusInAndSandboxFalse(String email, Collection<LeadStatus> statuses);

    Optional<Lead> findFirstByClientIdOrderByCreatedAtDesc(Long clientId);
}
