package com.adrifit.backend.jobs;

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

/** A run of the daily job ("última ejecución" in Cobros). */
@Entity
@Table(name = "daily_job_runs")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DailyJobRun {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @Column(name = "finished_at", nullable = false)
    private Instant finishedAt;

    /** Launched by the trainer ("Ejecutar renovaciones ahora") instead of the schedule. */
    @Column(nullable = false)
    private boolean manual;

    /** null: scheduled run (every space); otherwise the space of the trainer who launched it. */
    @Column
    private Boolean sandbox;

    /** Charges created by the renewals of the run for real clients. */
    @Column(name = "charges_created", nullable = false)
    private int chargesCreated;

    /** The same for the clients of the test space. */
    @Column(name = "test_charges_created", nullable = false)
    private int testChargesCreated;

    /** Renewals or steps that failed (details in the log). */
    @Column(nullable = false)
    private int errors;
}
