package com.adrifit.backend.video.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.Filter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.annotation.LastModifiedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/**
 * The trainer's demonstration of an exercise. Routine exercises are matched to it by name
 * ({@link #exerciseKey}, see {@code ExerciseKeys}): one video serves every routine with that exercise.
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "sandbox = :sandbox")
@Entity
@Table(name = "exercise_videos")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ExerciseVideo {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Exercise name normalised (lower case, no accents, single spaces). */
    @Column(name = "exercise_key", nullable = false, length = 150)
    private String exerciseKey;

    /** As the trainer wrote it the last time he uploaded the video. */
    @Column(name = "exercise_name", nullable = false, length = 150)
    private String exerciseName;

    @Column(name = "storage_key", nullable = false, length = 500)
    private String storageKey;

    @Column(name = "content_type", nullable = false, length = 50)
    private String contentType;

    @Column(name = "file_size", nullable = false)
    private Long fileSize;

    @Column(name = "duration_seconds")
    private Integer durationSeconds;

    /** Uploaded by the test trainer (test space). Set on save. */
    @Column(nullable = false)
    private boolean sandbox;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @LastModifiedDate
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @jakarta.persistence.PrePersist
    void markSpace() {
        if (!sandbox) {
            sandbox = com.adrifit.backend.common.space.SpaceContext.testTrainerNow();
        }
    }
}
