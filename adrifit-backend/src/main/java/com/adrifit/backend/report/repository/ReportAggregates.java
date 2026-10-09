package com.adrifit.backend.report.repository;

import com.adrifit.backend.report.domain.ReportStatus;
import com.adrifit.backend.report.domain.WeeklyReport;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

/**
 * Check-in figures of every client in one query each (review schedule, trainer's "Hoy" panel), instead
 * of one query per client. JPQL, so the trainer's space filter applies as in any other list.
 */
public interface ReportAggregates extends Repository<WeeklyReport, Long> {

    /** [clientId, last reviewedAt] of every client with a reviewed check-in. */
    @Query("SELECT r.client.id, MAX(r.reviewedAt) FROM WeeklyReport r WHERE r.reviewedAt IS NOT NULL GROUP BY r.client.id")
    List<Object[]> lastReviewedAtByClient();

    /** [clientId, last createdAt] of every client that ever sent a check-in. */
    @Query("SELECT r.client.id, MAX(r.createdAt) FROM WeeklyReport r GROUP BY r.client.id")
    List<Object[]> lastSentAtByClient();

    /** [reportId, clientId, createdAt] of the check-ins in that status, newest first. */
    @Query("SELECT r.id, r.client.id, r.createdAt FROM WeeklyReport r WHERE r.status = :status ORDER BY r.createdAt DESC, r.id DESC")
    List<Object[]> byStatusNewestFirst(ReportStatus status);

    /** [clientId, reportId, weight] of every check-in of those clients, oldest first (numbering, weight change). */
    @Query("SELECT r.client.id, r.id, r.weight FROM WeeklyReport r WHERE r.client.id IN :clientIds ORDER BY r.createdAt ASC, r.id ASC")
    List<Object[]> historyOf(Collection<Long> clientIds);

    /** [reportId, number of photos] of those check-ins. */
    @Query("SELECT p.reportId, COUNT(p) FROM ProgressPhoto p WHERE p.reportId IN :reportIds GROUP BY p.reportId")
    List<Object[]> photoCounts(Collection<Long> reportIds);

    /** [clientId, reviewedAt] of the check-ins reviewed in [from, to). */
    @Query("SELECT r.client.id, r.reviewedAt FROM WeeklyReport r WHERE r.reviewedAt >= :from AND r.reviewedAt < :to")
    List<Object[]> reviewedBetween(Instant from, Instant to);

    /** Clients that sent a check-in in [from, to). */
    @Query("SELECT DISTINCT r.client.id FROM WeeklyReport r WHERE r.createdAt >= :from AND r.createdAt < :to")
    List<Long> clientsThatSentBetween(Instant from, Instant to);
}
