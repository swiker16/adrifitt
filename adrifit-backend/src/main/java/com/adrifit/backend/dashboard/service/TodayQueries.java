package com.adrifit.backend.dashboard.service;

import com.adrifit.backend.lead.domain.Lead;
import com.adrifit.backend.lead.domain.LeadStatus;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.video.domain.TechniqueVideo;
import com.adrifit.backend.video.domain.VideoSource;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Aggregate queries of the trainer's "Hoy" panel: one query per figure for every client at once (never
 * one per client). All JPQL, so the trainer's space filter applies (SpaceFilterConfig).
 */
@Component
@Transactional(readOnly = true)
public class TodayQueries {

    @PersistenceContext
    private EntityManager em;

    /** [clientId, assignedAt, workoutId, workoutName, daysPerWeek, durationWeeks] of every active routine. */
    public List<Object[]> activeRoutines() {
        return em.createQuery("SELECT cw.clientId, cw.assignedAt, w.id, w.name, w.daysPerWeek, w.durationWeeks "
                + "FROM ClientWorkout cw JOIN cw.workout w WHERE cw.active = true", Object[].class).getResultList();
    }

    /** [workoutId, dayNumber] of those routines (their days, for routines saved without daysPerWeek). */
    public List<Object[]> routineDays(Collection<Long> workoutIds) {
        if (workoutIds.isEmpty()) {
            return List.of();
        }
        return em.createQuery("SELECT DISTINCT e.workout.id, e.dayNumber FROM WorkoutExercise e WHERE e.workout.id IN :ids",
                Object[].class).setParameter("ids", workoutIds).getResultList();
    }

    /** [clientId, last performedOn] of every client that ever logged a session. */
    public List<Object[]> lastTrainedOnByClient() {
        return em.createQuery("SELECT l.clientId, MAX(l.performedOn) FROM WorkoutLog l GROUP BY l.clientId", Object[].class)
                .getResultList();
    }

    /** [clientId, performedOn] of the days with a logged session from that date on (one row per client and day). */
    public List<Object[]> trainingDaysSince(LocalDate from) {
        return em.createQuery("SELECT DISTINCT l.clientId, l.performedOn FROM WorkoutLog l WHERE l.performedOn >= :from",
                Object[].class).setParameter("from", from).getResultList();
    }

    /** [clientId, unread count, first unread createdAt, newest unread id] of the client messages the trainer hasn't read. */
    public List<Object[]> unreadFromClients() {
        return em.createQuery("SELECT m.clientId, COUNT(m), MIN(m.createdAt), MAX(m.id) FROM Message m "
                        + "WHERE m.senderRole = :role AND m.readAt IS NULL GROUP BY m.clientId", Object[].class)
                .setParameter("role", Role.CLIENT).getResultList();
    }

    /** [id, content] of those messages. */
    public List<Object[]> messageContents(Collection<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return em.createQuery("SELECT m.id, m.content FROM Message m WHERE m.id IN :ids", Object[].class)
                .setParameter("ids", ids).getResultList();
    }

    /** Client technique videos waiting for a correction, oldest first. */
    public List<TechniqueVideo> videosToReview(int limit) {
        return em.createQuery("SELECT v FROM TechniqueVideo v WHERE v.source = :source AND v.reviewedAt IS NULL "
                        + "ORDER BY v.createdAt ASC, v.id ASC", TechniqueVideo.class)
                .setParameter("source", VideoSource.CLIENT).setMaxResults(limit).getResultList();
    }

    /** New website requests and answered questionnaires, oldest first. */
    public List<Lead> leadsToReview(int limit) {
        return em.createQuery("SELECT l FROM Lead l WHERE l.status IN :statuses AND l.forClient = false ORDER BY l.createdAt ASC, l.id ASC", Lead.class)
                .setParameter("statuses", List.of(LeadStatus.NEW, LeadStatus.QUESTIONNAIRE_COMPLETED))
                .setMaxResults(limit).getResultList();
    }

    /** [id, name] of those plans. */
    public List<Object[]> planNames(Collection<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return em.createQuery("SELECT p.id, p.name FROM Plan p WHERE p.id IN :ids", Object[].class)
                .setParameter("ids", ids).getResultList();
    }
}
