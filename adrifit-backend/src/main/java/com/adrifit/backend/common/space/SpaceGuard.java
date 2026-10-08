package com.adrifit.backend.common.space;

import com.adrifit.backend.common.exception.ResourceNotFoundException;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The space check of every lookup by id. The Hibernate filter (see SpaceFilterConfig) only applies to
 * queries, never to {@code findById}, so each service passes what it loaded by id through here: a row
 * of the other space is answered exactly like a missing one (404). It does not depend on the URL
 * (ids also come in request bodies); ClientSpaceInterceptor stays as an extra layer.
 *
 * <p>Like the filter, it only scopes trainer web requests: clients (who only reach their own data),
 * jobs and public pages go through untouched.
 */
@Component
public class SpaceGuard {

    private final SpaceContext space;
    private final JdbcTemplate jdbc;

    public SpaceGuard(SpaceContext space, JdbcTemplate jdbc) {
        this.space = space;
        this.jdbc = jdbc;
    }

    /** Something with its own space flag (client, routine, diet, website request). */
    public void requireSameSpace(boolean sandbox, String notFoundMessage) {
        Optional<Boolean> trainer = space.trainerSpace();
        if (trainer.isPresent() && trainer.get() != sandbox) {
            throw new ResourceNotFoundException(notFoundMessage);
        }
    }

    /** Something that belongs to a client (check-in, photo, analysis, video, payment, review…): the client's space. */
    public void requireClientSpace(Long clientId, String notFoundMessage) {
        Optional<Boolean> trainer = space.trainerSpace();
        if (trainer.isEmpty()) {
            return;
        }
        Boolean sandbox = clientId == null ? null : clientSandbox(clientId);
        if (sandbox == null || sandbox.booleanValue() != trainer.get()) {
            throw new ResourceNotFoundException(notFoundMessage);
        }
    }

    /**
     * Something with an optional client (task, e-mail): the client's space when it has one, its own flag
     * otherwise (the same rule as their Hibernate filter).
     */
    public void requireSpace(Long clientId, boolean ownSandbox, String notFoundMessage) {
        Optional<Boolean> trainer = space.trainerSpace();
        if (trainer.isEmpty()) {
            return;
        }
        Boolean sandbox = clientId == null ? null : clientSandbox(clientId);
        if ((sandbox != null ? sandbox : ownSandbox) != trainer.get()) {
            throw new ResourceNotFoundException(notFoundMessage);
        }
    }

    /** Space of a client (true = test space); null when it does not exist. Plain SQL: no filter involved. */
    public Boolean clientSandbox(Long clientId) {
        List<Boolean> rows = jdbc.queryForList("SELECT sandbox FROM clients WHERE id = ?", Boolean.class, clientId);
        return rows.isEmpty() ? null : rows.get(0);
    }
}
