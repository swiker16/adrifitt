package com.adrifit.backend.common.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.TestClock;
import java.time.Duration;
import org.junit.jupiter.api.Test;

/** Per-key limits kept in memory: sliding window, and bounded whatever the number of keys. */
class SlidingWindowLimiterTest {

    private final TestClock clock = new TestClock();

    @Test
    void tryAcquire_allowsUpToTheLimitPerKey_untilTheWindowMoves() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(3, Duration.ofHours(1), 100, clock);

        assertThat(limiter.tryAcquire("1.1.1.1")).isTrue();
        clock.advance(Duration.ofMinutes(10));
        assertThat(limiter.tryAcquire("1.1.1.1")).isTrue();
        assertThat(limiter.tryAcquire("1.1.1.1")).isTrue();
        assertThat(limiter.tryAcquire("1.1.1.1")).isFalse();
        assertThat(limiter.tryAcquire("2.2.2.2")).isTrue();   // other key, own count
        assertThat(limiter.retryAfter("1.1.1.1")).isEqualTo(Duration.ofMinutes(50));

        // The first one leaves the window: one more is allowed, not three.
        clock.advance(Duration.ofMinutes(50));
        assertThat(limiter.retryAfter("1.1.1.1")).isZero();
        assertThat(limiter.tryAcquire("1.1.1.1")).isTrue();
        assertThat(limiter.tryAcquire("1.1.1.1")).isFalse();
    }

    @Test
    void record_countsFailures_andResetForgetsThem() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(2, Duration.ofMinutes(15), 100, clock);

        limiter.record("ana");
        assertThat(limiter.isLimited("ana")).isFalse();
        limiter.record("ana");
        limiter.record("ana");   // over the limit: still limited, memory stays at the limit
        assertThat(limiter.isLimited("ana")).isTrue();

        limiter.reset("ana");
        assertThat(limiter.isLimited("ana")).isFalse();

        limiter.record("luis");
        limiter.record("luis");
        clock.advance(Duration.ofMinutes(15));
        assertThat(limiter.isLimited("luis")).isFalse();
        assertThat(limiter.size()).isZero();   // expired keys are dropped when looked at
    }

    @Test
    void memoryIsBounded_droppingTheLeastRecentlyUsedKeys() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(1, Duration.ofHours(1), 3, clock);

        limiter.record("a");
        limiter.record("b");
        limiter.record("c");
        assertThat(limiter.isLimited("a")).isTrue();   // "a" used again: "b" is now the oldest
        limiter.record("d");

        assertThat(limiter.size()).isEqualTo(3);
        assertThat(limiter.isLimited("b")).isFalse();
        assertThat(limiter.isLimited("a")).isTrue();
        assertThat(limiter.isLimited("d")).isTrue();

        // A flood of new keys never grows the map past its cap.
        for (int i = 0; i < 10_000; i++) {
            limiter.record("10.0." + (i / 250) + "." + (i % 250));
        }
        assertThat(limiter.size()).isEqualTo(3);
    }

    @Test
    void longKeysAreStoredHashed_andBlankKeysShareOneSlot() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(1, Duration.ofHours(1), 10, clock);
        String huge = "x".repeat(100_000);

        limiter.record(huge);
        assertThat(limiter.isLimited(huge)).isTrue();
        assertThat(limiter.isLimited("x".repeat(99_999))).isFalse();

        limiter.record(null);
        assertThat(limiter.isLimited(" ")).isTrue();
    }
}
