package com.adrifit.backend.testimonial.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import org.hibernate.annotations.Filter;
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
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;

/**
 * Review written by a client for the public landing page. Only clients can write them and only
 * once (unique client_id); they cannot be edited afterwards and only appear once the trainer approves them.
 */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "testimonials")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Testimonial {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false, unique = true)
    private Long clientId;

    /** Public display name, e.g. "Laura M.". */
    @Column(name = "author_name", nullable = false, length = 100)
    private String authorName;

    @Column(name = "plan_name", length = 100)
    private String planName;

    @Column(nullable = false)
    private Integer rating;

    @Column(nullable = false, length = 1000)
    private String content;

    /**
     * Shown on the landing. New reviews are hidden until the trainer approves them; the trainer can
     * hide them again at any time (it cannot edit them).
     */
    @Column(nullable = false)
    @Builder.Default
    private boolean visible = false;

    /** Last time the trainer published or hid it; null = waiting for the trainer's approval. */
    @Column(name = "reviewed_at")
    private Instant reviewedAt;

    /**
     * Order on the landing chosen by the trainer (1, 2, 3…). 0 = never ordered: those go first, newest
     * first, until the trainer places them.
     */
    @Column(name = "display_order", nullable = false)
    @Builder.Default
    private int displayOrder = 0;

    /** Featured: the first one on the landing. Only one per space, and only while it is visible. */
    @Column(nullable = false)
    @Builder.Default
    private boolean pinned = false;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
