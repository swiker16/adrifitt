package com.adrifit.backend.lead.repository;

import com.adrifit.backend.lead.domain.LeadPhoto;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LeadPhotoRepository extends JpaRepository<LeadPhoto, Long> {

    List<LeadPhoto> findByLeadIdOrderByIdAsc(Long leadId);
}
