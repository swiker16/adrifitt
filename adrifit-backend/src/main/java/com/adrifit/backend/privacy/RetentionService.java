package com.adrifit.backend.privacy;

import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.lead.service.LeadService;
import com.adrifit.backend.task.domain.TaskPriority;
import com.adrifit.backend.task.domain.TaskStatus;
import com.adrifit.backend.task.domain.TaskType;
import com.adrifit.backend.task.domain.TrainerTask;
import com.adrifit.backend.task.repository.TrainerTaskRepository;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Storage limitation (GDPR art. 5.1.e), one step of the daily job:
 * <ul>
 *   <li>requests that never became clients (or whose client was deleted) are deleted with their questionnaire
 *       and photos {@code leadsMonths} after their last change;</li>
 *   <li>stored copies of sent e-mails are deleted {@code emailsMonths} after they were sent;</li>
 *   <li>former clients (no active subscription for {@code formerClientsMonths}): the trainer gets a task to
 *       delete them, again every month while he is still there. Not automatic, so nothing he still needs (billing
 *       records, a client about to come back) disappears by surprise.</li>
 * </ul>
 */
@Service
public class RetentionService {

    private static final Logger log = LoggerFactory.getLogger(RetentionService.class);
    static final String FORMER_CLIENT_TASK_TITLE = "Plazo de conservación cumplido (RGPD)";

    private final RetentionProperties retention;
    private final LeadService leads;
    private final EmailService emails;
    private final TrainerTaskRepository tasks;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public RetentionService(RetentionProperties retention, LeadService leads, EmailService emails,
                            TrainerTaskRepository tasks, JdbcTemplate jdbc, Clock clock) {
        this.retention = retention;
        this.leads = leads;
        this.emails = emails;
        this.tasks = tasks;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public record Result(int leadsDeleted, int emailsDeleted, int formerClientTasks) {
    }

    /** Each step commits on its own: one that fails doesn't undo (or block) the others. */
    public Result apply(LocalDate today) {
        int leadsDeleted = retention.leadsMonths() > 0
                ? leads.purgeInactiveBefore(startOf(today.minusMonths(retention.leadsMonths()))) : 0;
        int emailsDeleted = retention.emailsMonths() > 0
                ? emails.purgeSentBefore(startOf(today.minusMonths(retention.emailsMonths()))) : 0;
        int formerClients = retention.formerClientsMonths() > 0
                ? remindFormerClients(today, today.minusMonths(retention.formerClientsMonths())) : 0;
        if (leadsDeleted + emailsDeleted + formerClients > 0) {
            log.info("Retention: {} old requests deleted, {} old e-mails deleted, {} former clients to review",
                    leadsDeleted, emailsDeleted, formerClients);
        }
        return new Result(leadsDeleted, emailsDeleted, formerClients);
    }

    /** A task per former client while he is still there: no pending one and none closed in the last month. */
    private int remindFormerClients(LocalDate today, LocalDate endedBefore) {
        var rows = jdbc.queryForList("""
                SELECT c.id, c.first_name, c.last_name, c.sandbox FROM clients c
                WHERE EXISTS (SELECT 1 FROM subscriptions s WHERE s.client_id = c.id)
                  AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.client_id = c.id AND s.active = TRUE)
                  AND (SELECT MAX(COALESCE(s.end_date, s.renewal_date)) FROM subscriptions s WHERE s.client_id = c.id) < ?
                  AND NOT EXISTS (SELECT 1 FROM trainer_tasks t WHERE t.client_id = c.id AND t.title = ?
                                  AND (t.status = 'PENDING' OR t.completed_at >= ?))
                """, endedBefore, FORMER_CLIENT_TASK_TITLE, java.sql.Timestamp.from(startOf(today.minusMonths(1))));
        for (var row : rows) {
            String name = (row.get("first_name") + " " + row.get("last_name")).trim();
            tasks.save(TrainerTask.builder()
                    .title(FORMER_CLIENT_TASK_TITLE)
                    .description(name + " no tiene suscripción desde hace más de " + retention.formerClientsMonths()
                            + " meses. Según la política de privacidad sus datos ya no deben conservarse: guarda fuera de "
                            + "la app los datos de facturación que debas conservar por ley y elimina el cliente desde su ficha. "
                            + "Mientras siga en la app te lo recordaremos cada mes; si vuelve a entrenar contigo, al activar su "
                            + "suscripción dejará de avisarse.")
                    .clientId(((Number) row.get("id")).longValue())
                    .type(TaskType.OTHER)
                    .priority(TaskPriority.MEDIUM)
                    .status(TaskStatus.PENDING)
                    .dueDate(today.plusDays(30))
                    .autoGenerated(true)
                    .sandbox(Boolean.TRUE.equals(row.get("sandbox")))
                    .build());
        }
        return rows.size();
    }

    private java.time.Instant startOf(LocalDate day) {
        return ZonedDateTime.of(day.atStartOfDay(), clock.getZone()).toInstant();
    }
}
