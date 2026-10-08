package com.adrifit.backend.jobs;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Keeps the daily job from running twice at the same time (the 06:00 run and the trainer's "run now",
 * or two instances of the app): a flag in this JVM and, on PostgreSQL, a transaction-level advisory
 * lock held on a connection of its own for the whole run (released when that transaction ends, even
 * if the run fails or the connection drops). H2 (tests, local demo) only has the JVM flag.
 */
@Component
public class JobLock {

    private static final Logger log = LoggerFactory.getLogger(JobLock.class);

    /** Advisory lock key of the daily job ("ADRIFIT" + 1). */
    static final long DAILY_JOB_KEY = 0x4144524946495401L;

    private final DataSource dataSource;
    private final AtomicBoolean running = new AtomicBoolean();
    private volatile Boolean postgres;

    public JobLock(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    /** Runs the task unless another run holds the lock. @return its result, or empty when it was busy */
    public <T> Optional<T> runExclusively(Supplier<T> task) {
        if (!running.compareAndSet(false, true)) {
            return Optional.empty();
        }
        try {
            if (!isPostgres()) {
                return Optional.of(task.get());
            }
            try (Connection lock = dataSource.getConnection()) {
                lock.setAutoCommit(false);
                try {
                    if (!tryAdvisoryLock(lock)) {
                        return Optional.empty();
                    }
                    return Optional.of(task.get());
                } finally {
                    // Ends the transaction: releases the advisory lock.
                    lock.rollback();
                }
            } catch (SQLException e) {
                throw new IllegalStateException("Could not take the lock of the daily job", e);
            }
        } finally {
            running.set(false);
        }
    }

    private boolean tryAdvisoryLock(Connection c) throws SQLException {
        try (PreparedStatement st = c.prepareStatement("SELECT pg_try_advisory_xact_lock(?)")) {
            st.setLong(1, DAILY_JOB_KEY);
            try (ResultSet rs = st.executeQuery()) {
                boolean locked = rs.next() && rs.getBoolean(1);
                if (!locked) {
                    log.info("Daily job lock held by another instance");
                }
                return locked;
            }
        }
    }

    private boolean isPostgres() {
        Boolean value = postgres;
        if (value == null) {
            try (Connection c = dataSource.getConnection()) {
                value = "PostgreSQL".equalsIgnoreCase(c.getMetaData().getDatabaseProductName());
            } catch (SQLException e) {
                throw new IllegalStateException("Could not read the database type", e);
            }
            postgres = value;
        }
        return value;
    }
}
