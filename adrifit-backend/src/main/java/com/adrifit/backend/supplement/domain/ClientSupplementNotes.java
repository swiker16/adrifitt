package com.adrifit.backend.supplement.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** The trainer's description of a client's supplementation as a whole (one per client). */
@Entity
@Table(name = "client_supplement_notes")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ClientSupplementNotes {

    @Id
    @Column(name = "client_id")
    private Long clientId;

    @Column(nullable = false, length = 2000)
    private String notes;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
