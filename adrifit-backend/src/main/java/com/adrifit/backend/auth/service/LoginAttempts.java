package com.adrifit.backend.auth.service;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.common.security.IpKeys;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Brute-force protection for passwords: failed attempts are counted per username and per IP (IPv6:
 * per /64) for 15 minutes. Over the limit, the password is not even checked (429) until the window
 * frees up. Kept in memory (one instance).
 * <p>
 * Each check is counted as a failure <em>before</em> the password is compared ({@link #start}), in one
 * step for the username and the IP, so parallel requests can't all get past the limit while the
 * first ones are still being checked. A correct password then clears the username's count and gives
 * back its IP slot ({@link #succeeded}); a wrong one, or an unexpected error, leaves it counted.
 * <p>
 * Existing accounts are counted apart and never dropped to make room (one key per account at most),
 * so a flood of made-up usernames can't push a blocked account out of memory and unblock it. Made-up
 * usernames get the same answers (429 after 5) in a bounded map: losing one of those protects nothing.
 */
@Component
public class LoginAttempts {

    private static final Logger log = LoggerFactory.getLogger(LoginAttempts.class);
    static final int MAX_FAILURES_PER_USERNAME = 5;
    static final int MAX_FAILURES_PER_IP = 20;
    static final Duration WINDOW = Duration.ofMinutes(15);
    /** Unknown usernames / IPs remembered at most (memory bound under attack). */
    private static final int MAX_KEYS = 10_000;

    /** A password check in progress, already counted as a failure until it turns out right. */
    public record Attempt(String username, boolean knownAccount, String ip, Instant ipEvent) {
    }

    private final SlidingWindowLimiter byAccount;
    private final SlidingWindowLimiter byUnknownUsername;
    private final SlidingWindowLimiter byIp;

    public LoginAttempts(Clock clock) {
        // Bounded by the number of accounts: only usernames that exist get here.
        this.byAccount = new SlidingWindowLimiter(MAX_FAILURES_PER_USERNAME, WINDOW, Integer.MAX_VALUE, clock);
        this.byUnknownUsername = new SlidingWindowLimiter(MAX_FAILURES_PER_USERNAME, WINDOW, MAX_KEYS, clock);
        this.byIp = new SlidingWindowLimiter(MAX_FAILURES_PER_IP, WINDOW, MAX_KEYS, clock);
    }

    /**
     * Counts the attempt (username and IP) before the password is checked; finish it with
     * {@link #succeeded} or {@link #failed}.
     *
     * @param knownAccount an account with that username (ignoring case) exists
     * @throws TooManyRequestsException when the username or the IP has too many recent failures
     */
    public synchronized Attempt start(String username, boolean knownAccount, String ip) {
        String user = key(username);
        String ipKey = IpKeys.of(ip);
        SlidingWindowLimiter usernames = byUsername(knownAccount);
        Instant userEvent = usernames.reserve(user);
        Instant ipEvent = userEvent == null ? null : byIp.reserve(ipKey);
        if (ipEvent == null) {
            if (userEvent != null) {
                usernames.release(user, userEvent);
            }
            Duration wait = usernames.retryAfter(user);
            Duration ipWait = byIp.retryAfter(ipKey);
            throw tooMany(ipWait.compareTo(wait) > 0 ? ipWait : wait);
        }
        return new Attempt(user, knownAccount, ipKey, ipEvent);
    }

    /** Wrong password: the attempt stays counted. */
    public synchronized void failed(Attempt attempt) {
        if (byUsername(attempt.knownAccount()).isLimited(attempt.username()) || byIp.isLimited(attempt.ip())) {
            log.warn("Too many failed password attempts: username '{}' from {} blocked for a while",
                    clip(attempt.username()), attempt.ip());
        }
    }

    /** Right password: the username starts from zero and the IP gets its slot back. */
    public synchronized void succeeded(Attempt attempt) {
        byUsername(attempt.knownAccount()).reset(attempt.username());
        byIp.release(attempt.ip(), attempt.ipEvent());
    }

    /** Forgets every count (tests). */
    public synchronized void clear() {
        byAccount.clear();
        byUnknownUsername.clear();
        byIp.clear();
    }

    private SlidingWindowLimiter byUsername(boolean knownAccount) {
        return knownAccount ? byAccount : byUnknownUsername;
    }

    private static TooManyRequestsException tooMany(Duration wait) {
        long minutes = Math.max(1, (wait.toSeconds() + 59) / 60);
        return new TooManyRequestsException("Demasiados intentos fallidos. Espera " + minutes
                + (minutes == 1 ? " minuto" : " minutos") + " y vuelve a intentarlo.");
    }

    private static String key(String username) {
        return username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
    }

    private static String clip(String value) {
        String v = value == null ? "" : value.replaceAll("[\\r\\n]", " ");
        return v.length() > 60 ? v.substring(0, 60) + "…" : v;
    }
}
