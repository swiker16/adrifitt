package com.adrifit.backend.video.repository;

import com.adrifit.backend.video.domain.TechniqueVideo;
import com.adrifit.backend.video.domain.VideoSource;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TechniqueVideoRepository extends JpaRepository<TechniqueVideo, Long> {

    List<TechniqueVideo> findByClientIdOrderByCreatedAtDesc(Long clientId);

    List<TechniqueVideo> findAllByOrderByCreatedAtDesc();

    List<TechniqueVideo> findBySourceAndReviewedAtIsNullOrderByCreatedAtAsc(VideoSource source);

    long countBySourceAndReviewedAtIsNull(VideoSource source);

    /** Clients that already have this file (shared copies point to the same stored file). */
    @Query("select distinct v.clientId from TechniqueVideo v where v.storageKey = :storageKey")
    List<Long> findClientIdsByStorageKey(@Param("storageKey") String storageKey);

    /**
     * Rows still using a stored file, in every space (native: the space filter does not apply), so a
     * file is only removed from storage when its last copy goes.
     */
    @Query(value = "select count(*) from technique_videos where storage_key = :storageKey", nativeQuery = true)
    long countAllByStorageKey(@Param("storageKey") String storageKey);

    /** Trainer videos not yet seen by the client + corrections not yet read. */
    @Query("""
            select count(v) from TechniqueVideo v
            where v.clientId = :clientId and v.clientSeenAt is null
              and (v.source = com.adrifit.backend.video.domain.VideoSource.TRAINER or v.reviewedAt is not null)
            """)
    long countUnseenByClient(@Param("clientId") Long clientId);
}
