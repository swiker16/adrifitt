package com.adrifit.backend.message.stream;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.common.security.SecureTokens;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * Single-use tickets to open the message stream. {@code EventSource} can't send the
 * {@code Authorization} header and the session token must not travel in a URL (logs, proxies,
 * history), so the app asks for a ticket with its session ({@code POST /api/messages/stream-ticket})
 * and opens {@code GET /api/messages/stream?ticket=…} with it: it works once and only for 30 seconds.
 * Only its SHA-256 is kept, in memory (a restart just makes the app ask for a new one).
 */
@Component
public class StreamTickets {

    public static final Duration TTL = Duration.ofSeconds(30);

    /** Far more than one trainer and his clients ever need at once: a ceiling against abuse. */
    static final int MAX_PENDING = 5_000;

    /** Who the ticket was given to and the version of the session it was asked with. */
    public record Holder(long userId, int tokenVersion) {
    }

    public record Issued(String ticket, Instant expiresAt) {
    }

    private record Pending(Holder holder, Instant expiresAt) {
    }

    private final Map<String, Pending> pending = new ConcurrentHashMap<>();
    private final Clock clock;

    public StreamTickets(Clock clock) {
        this.clock = clock;
    }

    public Issued issue(long userId, int tokenVersion) {
        Instant now = Instant.now(clock);
        pending.values().removeIf(p -> !p.expiresAt().isAfter(now));
        if (pending.size() >= MAX_PENDING) {
            throw new TooManyRequestsException("Demasiadas conexiones a la vez. Inténtalo de nuevo en unos segundos.");
        }
        String ticket = SecureTokens.generate();
        Instant expiresAt = now.plus(TTL);
        pending.put(SecureTokens.hash(ticket), new Pending(new Holder(userId, tokenVersion), expiresAt));
        return new Issued(ticket, expiresAt);
    }

    /** The holder of a valid ticket, which stops working right away; empty when unknown, used or expired. */
    public Optional<Holder> consume(String ticket) {
        if (ticket == null || ticket.isBlank() || ticket.length() > 100) {
            return Optional.empty();
        }
        Pending p = pending.remove(SecureTokens.hash(ticket));
        if (p == null || !p.expiresAt().isAfter(Instant.now(clock))) {
            return Optional.empty();
        }
        return Optional.of(p.holder());
    }

    int size() {
        return pending.size();
    }
}
