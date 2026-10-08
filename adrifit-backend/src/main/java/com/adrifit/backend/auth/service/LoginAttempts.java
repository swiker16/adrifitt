package com.adrifit.backend.auth.service;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import java.time.Clock;
import java.time.Duration;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Brute-force protection for passwords: failed attempts are counted per username and per IP for
 * 15 minutes. Over the limit, the password is not even checked (429) until the window frees up.
 * A correct password clears the username's count, never the IP's. Kept in memory (one instance).
 */
@Component
public class LoginAttempts {

    private static final Logger log = LoggerFactory.getLogger(LoginAttempts.class);
    static final int MAX_FAILURES_PER_USERNAME = 5;
    static final int MAX_FAILURES_PER_IP = 20;
    static final Duration WINDOW = Duration.ofMinutes(15);
    /** Different usernames / IPs remembered at most (memory bound under attack). */
    private static final int MAX_KEYS = 10_000;

    private final SlidingWindowLimiter byUsername;
    private final SlidingWindowLimiter byIp;

    public LoginAttempts(Clock clock) {
        this.byUsername = new SlidingWindowLimiter(MAX_FAILURES_PER_USERNAME, WINDOW, MAX_KEYS, clock);
        this.byIp = new SlidingWindowLimiter(MAX_FAILURES_PER_IP, WINDOW, MAX_KEYS, clock);
    }

    /** @throws TooManyRequestsException when the username or the IP has too many recent failures */
    public void checkAllowed(String username, String ip) {
        String user = key(username);
        Duration wait = byUsername.retryAfter(user);
        Duration ipWait = byIp.retryAfter(ip);
        if (ipWait.compareTo(wait) > 0) {
            wait = ipWait;
        }
        if (!wait.isZero()) {
            long minutes = Math.max(1, (wait.toSeconds() + 59) / 60);
            throw new TooManyRequestsException("Demasiados intentos fallidos. Espera " + minutes
                    + (minutes == 1 ? " minuto" : " minutos") + " y vuelve a intentarlo.");
        }
    }

    public void failed(String username, String ip) {
        String user = key(username);
        byUsername.record(user);
        byIp.record(ip);
        if (byUsername.isLimited(user) || byIp.isLimited(ip)) {
            log.warn("Too many failed password attempts: username '{}' from {} blocked for a while",
                    clip(username), ip);
        }
    }

    public void succeeded(String username) {
        byUsername.reset(key(username));
    }

    /** Forgets every count (tests). */
    public void clear() {
        byUsername.clear();
        byIp.clear();
    }

    private static String key(String username) {
        return username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
    }

    private static String clip(String value) {
        String v = value == null ? "" : value.replaceAll("[\\r\\n]", " ");
        return v.length() > 60 ? v.substring(0, 60) + "…" : v;
    }
}
