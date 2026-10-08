package com.adrifit.backend.jobs;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;

/** The daily job never runs twice at once: in this JVM, and across instances on PostgreSQL. */
class JobLockTest {

    /** A database of that product: the first connection answers the product name, the next ones are {@code lock}. */
    private static DataSource database(String product, Connection lock) throws Exception {
        DataSource dataSource = mock(DataSource.class);
        Connection metaConnection = mock(Connection.class);
        DatabaseMetaData meta = mock(DatabaseMetaData.class);
        when(metaConnection.getMetaData()).thenReturn(meta);
        when(meta.getDatabaseProductName()).thenReturn(product);
        when(dataSource.getConnection()).thenReturn(metaConnection, lock);
        return dataSource;
    }

    /** Connection whose PostgreSQL advisory lock answers {@code granted}. */
    private static Connection advisoryLock(boolean granted, PreparedStatement statement) throws Exception {
        Connection connection = mock(Connection.class);
        ResultSet result = mock(ResultSet.class);
        when(connection.prepareStatement("SELECT pg_try_advisory_xact_lock(?)")).thenReturn(statement);
        when(statement.executeQuery()).thenReturn(result);
        when(result.next()).thenReturn(true);
        when(result.getBoolean(1)).thenReturn(granted);
        return connection;
    }

    @Test
    void secondRunWhileTheFirstIsGoing_isRefused() throws Exception {
        JobLock lock = new JobLock(database("H2", null));
        CountDownLatch started = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CompletableFuture<Optional<String>> first = CompletableFuture.supplyAsync(() -> lock.runExclusively(() -> {
            started.countDown();
            try {
                release.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            return "first";
        }));
        assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();

        AtomicBoolean secondRan = new AtomicBoolean();
        assertThat(lock.runExclusively(() -> secondRan.getAndSet(true))).isEmpty();
        assertThat(secondRan).isFalse();

        release.countDown();
        assertThat(first.get(10, TimeUnit.SECONDS)).contains("first");
        assertThat(lock.runExclusively(() -> "again")).as("free again once finished").contains("again");
    }

    @Test
    void aFailedRun_releasesTheLock() throws Exception {
        JobLock lock = new JobLock(database("H2", null));
        assertThatThrownBy(() -> lock.runExclusively(() -> {
            throw new IllegalStateException("boom");
        })).hasMessage("boom");
        assertThat(lock.runExclusively(() -> 1)).contains(1);
    }

    @Test
    void h2_noAdvisoryLock() throws Exception {
        Connection unused = mock(Connection.class);
        assertThat(new JobLock(database("H2", unused)).runExclusively(() -> "ok")).contains("ok");
        verify(unused, never()).prepareStatement(anyString());
    }

    @Test
    void postgres_anotherInstanceHoldsTheLock_doesNotRun() throws Exception {
        PreparedStatement statement = mock(PreparedStatement.class);
        Connection connection = advisoryLock(false, statement);
        AtomicBoolean ran = new AtomicBoolean();

        assertThat(new JobLock(database("PostgreSQL", connection)).runExclusively(() -> ran.getAndSet(true))).isEmpty();

        assertThat(ran).isFalse();
        verify(connection).rollback();
        verify(connection).close();
    }

    @Test
    void postgres_lockGranted_runsAndReleasesIt() throws Exception {
        PreparedStatement statement = mock(PreparedStatement.class);
        Connection connection = advisoryLock(true, statement);

        assertThat(new JobLock(database("PostgreSQL", connection)).runExclusively(() -> "done")).contains("done");

        verify(statement).setLong(1, JobLock.DAILY_JOB_KEY);
        verify(connection).setAutoCommit(false);
        // The transaction-level advisory lock ends with the transaction; the connection goes back to the pool.
        verify(connection).rollback();
        verify(connection).close();
    }
}
