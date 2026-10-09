package com.adrifit.backend.message.stream;

import com.adrifit.backend.message.stream.ChatEvents.MessageSaved;
import com.adrifit.backend.message.stream.ChatEvents.MessagesRead;
import com.adrifit.backend.message.stream.ChatEvents.Presence;
import com.adrifit.backend.message.stream.ChatEvents.Read;
import com.adrifit.backend.message.stream.ChatEvents.Ready;
import com.adrifit.backend.message.stream.ChatEvents.Typing;
import com.adrifit.backend.user.domain.Role;
import jakarta.annotation.PreDestroy;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * The open message streams (one per tab or installed app) and what goes through them: new messages,
 * reads, "escribiendo…" and who is connected.
 *
 * <p>Who gets what: a conversation is the client's user plus the trainer(s) of the client's space
 * (the real trainer for real clients, the test trainer for test clients, like the push notifications).
 * A trainer is "en línea" for a client when any trainer of that space has the app open.
 *
 * <p>Everything (registering, sending, heartbeats) runs on one thread, in order: a message and its
 * read receipt never arrive swapped, and no request waits for a slow connection. Every 10 seconds a
 * {@code ping} keeps proxies from closing the stream and finds the connections that are gone (a closed
 * tab is only noticed when writing to it); every 30 seconds the ones whose session ended (new password,
 * account deleted) are closed and {@code users.last_seen_at} is saved. Leaving is announced after a
 * short grace period, so a quick reconnection (network change, a new ticket after the stream's time
 * limit) doesn't show the person offline for a second.
 */
@Component
public class ChatStreamHub {

    private static final Logger log = LoggerFactory.getLogger(ChatStreamHub.class);

    /** Open streams per account (tabs, devices): a new one beyond this closes the oldest. */
    static final int MAX_PER_USER = 8;

    private static final java.util.concurrent.atomic.AtomicLong SEQ = new java.util.concurrent.atomic.AtomicLong();

    /** One open stream. */
    static final class Conn {
        final SseEmitter emitter;
        final long userId;
        final Role role;
        /** Space: the client's for a client, the account's for a trainer. */
        final boolean sandbox;
        /** Client profile of a CLIENT user; null for a trainer. */
        final Long clientId;
        /** Version of the session the ticket was asked with (see User.tokenVersion). */
        final int tokenVersion;
        /** Opening order. */
        final long seq = SEQ.incrementAndGet();
        volatile boolean closed;

        Conn(SseEmitter emitter, long userId, Role role, boolean sandbox, Long clientId, int tokenVersion) {
            this.emitter = emitter;
            this.userId = userId;
            this.role = role;
            this.sandbox = sandbox;
            this.clientId = clientId;
            this.tokenVersion = tokenVersion;
        }

        /** Presence is per client user, and per space for the trainer side. */
        String presenceKey() {
            return role == Role.TRAINER ? "trainer:" + sandbox : "client:" + userId;
        }
    }

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final long timeoutMs;
    private final long graceMs;
    private final long checkMs;
    /** When the sessions were last checked and last_seen_at saved (worker only). */
    private long lastCheck;
    private final ScheduledExecutorService worker;
    private final Set<Conn> conns = ConcurrentHashMap.newKeySet();
    /** Presence keys announced as online and not yet as offline (only touched by the worker). */
    private final Set<String> announced = new HashSet<>();

    public ChatStreamHub(JdbcTemplate jdbc, Clock clock,
                         @Value("${adrifit.messages.stream.timeout-ms:1800000}") long timeoutMs,
                         @Value("${adrifit.messages.stream.heartbeat-ms:10000}") long heartbeatMs,
                         @Value("${adrifit.messages.stream.check-ms:30000}") long checkMs,
                         @Value("${adrifit.messages.stream.offline-grace-ms:5000}") long graceMs) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.timeoutMs = timeoutMs;
        this.graceMs = graceMs;
        this.checkMs = checkMs;
        this.worker = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "chat-stream");
            t.setDaemon(true);
            return t;
        });
        worker.scheduleWithFixedDelay(this::heartbeat, heartbeatMs, heartbeatMs, TimeUnit.MILLISECONDS);
    }

    // ── opening ─────────────────────────────────────────────────────────────

    /**
     * Opens a stream for the holder of a ticket; empty when the account no longer exists or its session
     * ended after the ticket was given (new password).
     */
    public Optional<SseEmitter> open(StreamTickets.Holder holder) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT u.role, u.sandbox, u.token_version, c.id AS client_id, c.sandbox AS client_sandbox "
                        + "FROM users u LEFT JOIN clients c ON c.user_id = u.id WHERE u.id = ?", holder.userId());
        if (rows.isEmpty() || ((Number) rows.get(0).get("token_version")).intValue() != holder.tokenVersion()) {
            return Optional.empty();
        }
        Map<String, Object> row = rows.get(0);
        Role role = Role.valueOf((String) row.get("role"));
        Long clientId = row.get("client_id") == null ? null : ((Number) row.get("client_id")).longValue();
        if (role == Role.CLIENT && clientId == null) {
            return Optional.empty();
        }
        boolean sandbox = Boolean.TRUE.equals(role == Role.CLIENT ? row.get("client_sandbox") : row.get("sandbox"));

        SseEmitter emitter = new SseEmitter(timeoutMs);
        Conn conn = new Conn(emitter, holder.userId(), role, sandbox, role == Role.CLIENT ? clientId : null,
                holder.tokenVersion());
        emitter.onCompletion(() -> run(() -> drop(conn)));
        emitter.onError(e -> run(() -> drop(conn)));
        // Time limit reached: the app opens a new one with a new ticket (the grace period hides the gap).
        emitter.onTimeout(emitter::complete);
        run(() -> register(conn));
        return Optional.of(emitter);
    }

    private void register(Conn conn) {
        if (conn.closed) {
            return;   // gone before it was registered
        }
        conns.add(conn);
        List<Conn> mine = conns.stream().filter(c -> c.userId == conn.userId)
                .sorted(java.util.Comparator.comparingLong(c -> c.seq)).toList();
        for (int i = 0; i < mine.size() - MAX_PER_USER; i++) {
            close(mine.get(i));   // the oldest ones: a forgotten tab, a device that never said goodbye…
        }
        touchLastSeen(List.of(conn.userId));
        send(conn, "ready", conn.role == Role.CLIENT
                ? new Ready(trainerOnline(conn.sandbox), List.of())
                : new Ready(false, onlineClientIds(conn.sandbox)));
        if (!conn.closed && announced.add(conn.presenceKey())) {
            announce(conn, true, null);
        }
    }

    // ── what the services publish ───────────────────────────────────────────

    @TransactionalEventListener(fallbackExecution = true)
    public void onMessage(MessageSaved e) {
        Long clientId = e.message().clientId();
        run(() -> toConversation(clientId, "message", e.message(), true, true));
    }

    @TransactionalEventListener(fallbackExecution = true)
    public void onRead(MessagesRead e) {
        run(() -> toConversation(e.clientId(), "read", new Read(e.clientId(), e.by(), e.readAt()), true, true));
    }

    /** "Escribiendo…" from one side to the other (not stored). */
    public void typing(Long clientId, Role from, boolean typing) {
        run(() -> toConversation(clientId, "typing", new Typing(clientId, from, typing),
                from == Role.TRAINER, from == Role.CLIENT));
    }

    // ── presence for the REST answers ───────────────────────────────────────

    public record Seen(boolean online, Instant lastSeenAt) {
    }

    /** The client's trainer: online when any trainer of that space has the app open. */
    public Seen trainerOf(boolean sandbox) {
        Timestamp last = jdbc.queryForObject(
                "SELECT MAX(last_seen_at) FROM users WHERE role = 'TRAINER' AND sandbox = ?", Timestamp.class, sandbox);
        return new Seen(trainerOnline(sandbox), last == null ? null : last.toInstant());
    }

    /** A user (a client's account). */
    public Seen user(Long userId) {
        if (userId == null) {
            return new Seen(false, null);
        }
        List<Timestamp> last = jdbc.queryForList("SELECT last_seen_at FROM users WHERE id = ?", Timestamp.class, userId);
        Timestamp t = last.isEmpty() ? null : last.get(0);
        return new Seen(isOnline(userId), t == null ? null : t.toInstant());
    }

    /** Several users at once (the trainer's inbox): one query. Users never seen are left out. */
    public Map<Long, Seen> users(Collection<Long> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        Map<Long, Seen> out = new HashMap<>();
        List<Long> ids = List.copyOf(userIds);
        for (int from = 0; from < ids.size(); from += 500) {
            List<Long> chunk = ids.subList(from, Math.min(ids.size(), from + 500));
            jdbc.query("SELECT id, last_seen_at FROM users WHERE id IN (" + placeholders(chunk.size()) + ")",
                    rs -> {
                        long id = rs.getLong("id");
                        Timestamp t = rs.getTimestamp("last_seen_at");
                        if (t != null || isOnline(id)) {
                            out.put(id, new Seen(isOnline(id), t == null ? null : t.toInstant()));
                        }
                    }, chunk.toArray());
        }
        return out;
    }

    /** Streams open right now (tests wait for the ones they closed to be gone). */
    public int openStreams() {
        return conns.size();
    }

    public boolean isOnline(long userId) {
        return conns.stream().anyMatch(c -> !c.closed && c.userId == userId);
    }

    private boolean trainerOnline(boolean sandbox) {
        return conns.stream().anyMatch(c -> !c.closed && c.role == Role.TRAINER && c.sandbox == sandbox);
    }

    private List<Long> onlineClientIds(boolean sandbox) {
        return conns.stream()
                .filter(c -> !c.closed && c.role == Role.CLIENT && c.sandbox == sandbox)
                .map(c -> c.clientId).distinct().sorted().toList();
    }

    // ── internals (worker thread) ───────────────────────────────────────────

    private void toConversation(Long clientId, String name, Object data, boolean toClient, boolean toTrainers) {
        if (clientId == null || conns.isEmpty()) {
            return;
        }
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT user_id, sandbox FROM clients WHERE id = ?", clientId);
        if (rows.isEmpty()) {
            return;
        }
        long clientUser = ((Number) rows.get(0).get("user_id")).longValue();
        boolean sandbox = Boolean.TRUE.equals(rows.get(0).get("sandbox"));
        for (Conn c : List.copyOf(conns)) {
            boolean isTheClient = c.role == Role.CLIENT && c.userId == clientUser;
            boolean isHisTrainer = c.role == Role.TRAINER && c.sandbox == sandbox;
            if ((toClient && isTheClient) || (toTrainers && isHisTrainer)) {
                send(c, name, data);
            }
        }
    }

    /** Tells the other side that {@code who} connected or left. */
    private void announce(Conn who, boolean online, Instant lastSeenAt) {
        Presence presence = new Presence(who.role, who.clientId, online, lastSeenAt);
        Role audience = who.role == Role.TRAINER ? Role.CLIENT : Role.TRAINER;
        for (Conn c : List.copyOf(conns)) {
            if (c.role == audience && c.sandbox == who.sandbox) {
                send(c, "presence", presence);
            }
        }
    }

    private void send(Conn c, String name, Object data) {
        if (c.closed) {
            return;
        }
        try {
            c.emitter.send(SseEmitter.event().name(name).data(data, MediaType.APPLICATION_JSON));
        } catch (Exception gone) {
            close(c);
        }
    }

    private void close(Conn c) {
        try {
            c.emitter.complete();
        } catch (Exception ignored) {
            // already closed by the container
        }
        drop(c);
    }

    private void drop(Conn c) {
        c.closed = true;
        if (!conns.remove(c)) {
            return;
        }
        touchLastSeen(List.of(c.userId));
        Runnable offlineCheck = () -> {
            String key = c.presenceKey();
            boolean stillThere = conns.stream().anyMatch(o -> o.presenceKey().equals(key));
            if (!stillThere && announced.remove(key)) {
                announce(c, false, Instant.now(clock));
            }
        };
        if (graceMs <= 0) {
            offlineCheck.run();
        } else {
            worker.schedule(() -> guarded(offlineCheck), graceMs, TimeUnit.MILLISECONDS);
        }
    }

    private void heartbeat() {
        guarded(() -> {
            if (conns.isEmpty()) {
                return;
            }
            long now = Instant.now(clock).toEpochMilli();
            List<Conn> all = List.copyOf(conns);
            boolean check = now - lastCheck >= checkMs;
            Map<Long, Integer> versions = new HashMap<>();
            if (check) {
                lastCheck = now;
                Set<Long> ids = all.stream().map(c -> c.userId).collect(Collectors.toSet());
                jdbc.query("SELECT id, token_version FROM users WHERE id IN (" + placeholders(ids.size()) + ")",
                        rs -> {
                            versions.put(rs.getLong("id"), rs.getInt("token_version"));
                        }, ids.toArray());
            }
            for (Conn c : all) {
                Integer version = versions.get(c.userId);
                if (check && (version == null || version != c.tokenVersion)) {
                    close(c);   // session ended: new password or account deleted
                } else {
                    send(c, "ping", now);
                }
            }
            if (check) {
                touchLastSeen(conns.stream().map(c -> c.userId).collect(Collectors.toSet()));
            }
        });
    }

    private void touchLastSeen(Collection<Long> userIds) {
        if (userIds.isEmpty()) {
            return;
        }
        try {
            List<Object> args = new java.util.ArrayList<>();
            args.add(Timestamp.from(Instant.now(clock)));
            args.addAll(userIds);
            jdbc.update("UPDATE users SET last_seen_at = ? WHERE id IN (" + placeholders(userIds.size()) + ")", args.toArray());
        } catch (Exception e) {
            log.debug("Could not save when users were last seen: {}", e.getMessage());
        }
    }

    private void run(Runnable task) {
        try {
            worker.execute(() -> guarded(task));
        } catch (java.util.concurrent.RejectedExecutionException shuttingDown) {
            // the application is stopping
        }
    }

    private static void guarded(Runnable task) {
        try {
            task.run();
        } catch (Exception e) {
            log.warn("Message stream: {}", e.toString());
        }
    }

    private static String placeholders(int n) {
        return String.join(",", java.util.Collections.nCopies(n, "?"));
    }

    @PreDestroy
    void shutdown() {
        worker.shutdownNow();
        for (Conn c : List.copyOf(conns)) {
            try {
                c.emitter.complete();
            } catch (Exception ignored) {
                // closing anyway
            }
        }
        conns.clear();
    }
}
