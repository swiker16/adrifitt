package com.adrifit.backend.common.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Events per key (an IP, a username, an account) in a sliding time window, for rate limits kept in
 * memory. Memory is bounded whatever the traffic: at most {@code maxKeys} keys (the least recently
 * used one is dropped first, so a cap only suits keys whose eviction gives nothing away: see
 * LoginAttempts) and at most {@code limit} timestamps per key. Thread-safe.
 */
public class SlidingWindowLimiter {

    private static final int MAX_KEY_LENGTH = 128;

    private final int limit;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Deque<Instant>> events;

    public SlidingWindowLimiter(int limit, Duration window, int maxKeys, Clock clock) {
        if (limit < 1 || maxKeys < 1 || window.isNegative() || window.isZero()) {
            throw new IllegalArgumentException("Invalid rate limit");
        }
        this.limit = limit;
        this.window = window;
        this.clock = clock;
        // Access order: keys that keep being used stay, idle ones are the first to go.
        this.events = new LinkedHashMap<>(64, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Deque<Instant>> eldest) {
                return size() > maxKeys;
            }
        };
    }

    /** Records the event unless the key has already reached the limit (then nothing is recorded). */
    public synchronized boolean tryAcquire(String key) {
        return reserve(key) != null;
    }

    /**
     * Like {@link #tryAcquire}, but returns the event recorded so it can be taken back with
     * {@link #release} (e.g. an attempt counted before knowing how it ends); null at the limit.
     */
    public synchronized Instant reserve(String key) {
        Deque<Instant> times = current(key, true);
        if (times.size() >= limit) {
            return null;
        }
        Instant now = clock.instant();
        times.addLast(now);
        return now;
    }

    /** Takes back one event returned by {@link #reserve} (nothing if it has already left the window). */
    public synchronized void release(String key, Instant event) {
        Deque<Instant> times = current(key, false);
        if (times != null && times.removeLastOccurrence(event) && times.isEmpty()) {
            events.remove(normalize(key));
        }
    }

    /** The key has reached the limit in the current window. */
    public synchronized boolean isLimited(String key) {
        Deque<Instant> times = current(key, false);
        return times != null && times.size() >= limit;
    }

    /** Time until the key is under the limit again (zero when it isn't limited). */
    public synchronized Duration retryAfter(String key) {
        Deque<Instant> times = current(key, false);
        if (times == null || times.size() < limit) {
            return Duration.ZERO;
        }
        // The oldest event that still counts has to leave the window.
        Duration left = Duration.between(clock.instant(), times.peekFirst().plus(window));
        return left.isNegative() ? Duration.ZERO : left;
    }

    public synchronized void reset(String key) {
        events.remove(normalize(key));
    }

    public synchronized void clear() {
        events.clear();
    }

    /** Keys currently kept in memory. */
    public synchronized int size() {
        return events.size();
    }

    private Deque<Instant> current(String key, boolean create) {
        String k = normalize(key);
        Instant cutoff = clock.instant().minus(window);
        Deque<Instant> times = events.get(k);
        if (times != null) {
            while (!times.isEmpty() && !times.peekFirst().isAfter(cutoff)) {
                times.pollFirst();
            }
            if (times.isEmpty() && !create) {
                events.remove(k);
                return null;
            }
        } else if (create) {
            times = new ArrayDeque<>();
            events.put(k, times);
        }
        return times;
    }

    /** Keys come from requests (a username can be anything): long ones are kept as their hash. */
    private static String normalize(String key) {
        if (key == null || key.isBlank()) {
            return "?";
        }
        return key.length() > MAX_KEY_LENGTH ? "#" + SecureTokens.hash(key) : key;
    }
}
