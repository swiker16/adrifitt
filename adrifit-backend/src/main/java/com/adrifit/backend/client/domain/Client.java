package com.adrifit.backend.client.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import org.hibernate.annotations.Filter;
import org.hibernate.annotations.FilterDef;
import org.hibernate.annotations.ParamDef;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.springframework.data.annotation.CreatedDate;
import org.springframework.data.jpa.domain.support.AuditingEntityListener;
import jakarta.persistence.EntityListeners;

@FilterDef(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, parameters = @ParamDef(name = "sandbox", type = Boolean.class))
@Filter(name = com.adrifit.backend.common.space.SpaceFilterConfig.FILTER, condition = "sandbox = :sandbox")
@Entity
@Table(name = "clients")
@EntityListeners(AuditingEntityListener.class)
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Client {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false, unique = true)
    private Long userId;

    @Column(name = "first_name", nullable = false)
    private String firstName;

    @Column(name = "last_name", nullable = false)
    private String lastName;

    @Column
    private String phone;

    @Column
    private String objective;

    @Column(name = "birth_date")
    private LocalDate birthDate;

    /** MUJER | HOMBRE | OTRO (chooses which body measurements the check-ins ask for). */
    @Column(length = 10)
    private String sex;

    @Column(columnDefinition = "TEXT")
    private String notes;

    /** Target weight (kg, one decimal) set by the trainer; null = none. */
    @Column(name = "target_weight_kg", precision = 5, scale = 1)
    private java.math.BigDecimal targetWeightKg;

    @Column(name = "trainer_id")
    private Long trainerId;

    /** Test client (test space): only the test trainer sees it. */
    @Column(nullable = false)
    private boolean sandbox;

    @Column(name = "photo_base64", columnDefinition = "TEXT")
    private String photoBase64;

    /** When the client came in through an import (Clientes › Importar); null otherwise. */
    @Column(name = "imported_at")
    private Instant importedAt;

    /** Imported and the activation email not sent yet (the trainer sends it after reviewing the import). */
    @Column(name = "invite_pending", nullable = false)
    @Builder.Default
    private boolean invitePending = false;

    /** Initial questionnaire emailed together with the activation of an imported client (null = none). */
    @Column(name = "invite_questionnaire", length = 20)
    private String inviteQuestionnaire;

    @CreatedDate
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
}
