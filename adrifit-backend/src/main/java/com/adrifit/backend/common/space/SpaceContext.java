package com.adrifit.backend.common.space;

import com.adrifit.backend.common.exception.BusinessException;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

/**
 * Real space vs test space. The app is for one trainer, but a test trainer and test clients can live
 * in the same database: each trainer only sees the clients (and everything about them) of his own
 * space. Accounts are marked as test accounts with {@code SANDBOX_USERNAMES} (see SandboxAccounts).
 *
 * <p>Only trainer web requests are scoped. Clients only ever read their own data; background jobs,
 * notifications and public pages work on every space.
 */
@Component
public class SpaceContext {

    private static final String ATTR = SpaceContext.class.getName() + ".sandbox";

    private static volatile SpaceContext instance;

    private final JdbcTemplate jdbc;

    public SpaceContext(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        instance = this;
    }

    /** For entities (@PrePersist): the current request comes from the test trainer. */
    public static boolean testTrainerNow() {
        SpaceContext ctx = instance;
        return ctx != null && ctx.isTestTrainer();
    }

    /**
     * Space of the trainer making the current web request (true = test space); empty when the request
     * is not from a trainer or there is no request (jobs, async notifications).
     */
    public Optional<Boolean> trainerSpace() {
        RequestAttributes attrs = RequestContextHolder.getRequestAttributes();
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (attrs == null || auth == null || !auth.isAuthenticated()
                || auth.getAuthorities().stream().noneMatch(a -> "ROLE_TRAINER".equals(a.getAuthority()))) {
            return Optional.empty();
        }
        Object cached = attrs.getAttribute(ATTR, RequestAttributes.SCOPE_REQUEST);
        if (cached instanceof Boolean b) {
            return Optional.of(b);
        }
        List<Boolean> rows = jdbc.queryForList("SELECT sandbox FROM users WHERE username = ?", Boolean.class, auth.getName());
        boolean sandbox = !rows.isEmpty() && Boolean.TRUE.equals(rows.get(0));
        attrs.setAttribute(ATTR, sandbox, RequestAttributes.SCOPE_REQUEST);
        return Optional.of(sandbox);
    }

    /** The current trainer is the test trainer. */
    public boolean isTestTrainer() {
        return trainerSpace().orElse(false);
    }

    /**
     * A real account needs an e-mail that a test account is using (e.g. the developer, who is also a
     * real client): the test account gets an internal address instead (it still signs in with its
     * username). Only from the real side, never the other way round.
     */
    public void releaseEmailFromTestAccounts(String email) {
        if (email == null || isTestTrainer()) {
            return;
        }
        int n = jdbc.update("UPDATE users SET email = CONCAT('prueba-', id, '@adrifit.invalid') "
                + "WHERE sandbox = TRUE AND LOWER(email) = LOWER(?)", email.trim());
        if (n > 0) {
            org.slf4j.LoggerFactory.getLogger(SpaceContext.class)
                    .info("Test space: a test account gave up the e-mail {} to a real account", email.trim());
        }
    }

    /** Settings shared with the real trainer (plans, bank account, questionnaires) can't be changed from the test account. */
    public void requireRealTrainer() {
        if (isTestTrainer()) {
            throw new BusinessException("Estás en la cuenta de pruebas: no puedes cambiar lo que comparte con el entrenador real "
                    + "(planes, cuenta bancaria y cuestionarios).");
        }
    }
}
