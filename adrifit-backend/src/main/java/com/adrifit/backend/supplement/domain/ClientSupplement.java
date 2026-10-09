package com.adrifit.backend.supplement.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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

/** A supplement the trainer gives a client: what, how much, when, and the hour suggested to remember it. */
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER,
        condition = "client_id IN (SELECT sc.id FROM clients sc WHERE sc.sandbox = :sandbox)")
@Entity
@Table(name = "client_supplements")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ClientSupplement {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_id", nullable = false)
    private Long clientId;

    @Column(nullable = false, length = 120)
    private String name;

    /** "5 g", "1 cápsula". */
    @Column(length = 120)
    private String dose;

    /** "En ayunas", "Con el desayuno", "Post-entreno". */
    @Column(length = 120)
    private String timing;

    @Column(length = 1000)
    private String notes;

    /** "HH:mm" (Spain): the hour its reminder starts with. */
    @Column(name = "suggested_time", length = 5)
    private String suggestedTime;

    @Column(name = "order_index", nullable = false)
    @Builder.Default
    private Integer orderIndex = 0;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
