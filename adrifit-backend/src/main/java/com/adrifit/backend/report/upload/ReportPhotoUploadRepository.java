package com.adrifit.backend.report.upload;

import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ReportPhotoUploadRepository extends JpaRepository<ReportPhotoUpload, Long> {

    List<ReportPhotoUpload> findByClientIdOrderByCreatedAtAsc(Long clientId);

    List<ReportPhotoUpload> findByCreatedAtBefore(Instant limit);
}
