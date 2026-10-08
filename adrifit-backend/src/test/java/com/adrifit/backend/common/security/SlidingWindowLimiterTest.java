package com.adrifit.backend.common.security;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.TestClock;
import java.time.Duration;
import java.time.Instant;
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
    void resetForgetsTheKey_andExpiredKeysAreDropped() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(2, Duration.ofMinutes(15), 100, clock);

        limiter.tryAcquire("ana");
        assertThat(limiter.isLimited("ana")).isFalse();
        limiter.tryAcquire("ana");
        assertThat(limiter.tryAcquire("ana")).isFalse();   // over the limit: still limited, memory stays at the limit
        assertThat(limiter.isLimited("ana")).isTrue();

        limiter.reset("ana");
        assertThat(limiter.isLimited("ana")).isFalse();

        limiter.tryAcquire("luis");
        limiter.tryAcquire("luis");
        clock.advance(Duration.ofMinutes(15));
        assertThat(limiter.isLimited("luis")).isFalse();
        assertThat(limiter.size()).isZero();   // expired keys are dropped when looked at
    }

    @Test
    void reserve_countsLikeTryAcquire_andReleaseGivesThatSlotBack() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(2, Duration.ofMinutes(15), 100, clock);

        Instant first = limiter.reserve("1.1.1.1");
        clock.advance(Duration.ofMinutes(5));
        Instant second = limiter.reserve("1.1.1.1");
        assertThat(first).isNotNull();
        assertThat(second).isNotNull();
        assertThat(limiter.reserve("1.1.1.1")).isNull();
        assertThat(limiter.retryAfter("1.1.1.1")).isEqualTo(Duration.ofMinutes(10));

        // The second one is taken back: the first still counts, with its own time.
        limiter.release("1.1.1.1", second);
        assertThat(limiter.isLimited("1.1.1.1")).isFalse();
        assertThat(limiter.reserve("1.1.1.1")).isNotNull();
        assertThat(limiter.retryAfter("1.1.1.1")).isEqualTo(Duration.ofMinutes(10));

        // Releasing an event that already left the window (or another key's) changes nothing.
        clock.advance(Duration.ofMinutes(15));
        limiter.release("1.1.1.1", first);
        limiter.release("2.2.2.2", first);
        assertThat(limiter.size()).isZero();
    }

    @Test
    void memoryIsBounded_droppingTheLeastRecentlyUsedKeys() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(1, Duration.ofHours(1), 3, clock);

        limiter.tryAcquire("a");
        limiter.tryAcquire("b");
        limiter.tryAcquire("c");
        assertThat(limiter.isLimited("a")).isTrue();   // "a" used again: "b" is now the oldest
        limiter.tryAcquire("d");

        assertThat(limiter.size()).isEqualTo(3);
        assertThat(limiter.isLimited("b")).isFalse();
        assertThat(limiter.isLimited("a")).isTrue();
        assertThat(limiter.isLimited("d")).isTrue();

        // A flood of new keys never grows the map past its cap.
        for (int i = 0; i < 10_000; i++) {
            limiter.tryAcquire("10.0." + (i / 250) + "." + (i % 250));
        }
        assertThat(limiter.size()).isEqualTo(3);
    }

    @Test
    void longKeysAreStoredHashed_andBlankKeysShareOneSlot() {
        SlidingWindowLimiter limiter = new SlidingWindowLimiter(1, Duration.ofHours(1), 10, clock);
        String huge = "x".repeat(100_000);

        limiter.tryAcquire(huge);
        assertThat(limiter.isLimited(huge)).isTrue();
        assertThat(limiter.isLimited("x".repeat(99_999))).isFalse();

        limiter.tryAcquire(null);
        assertThat(limiter.isLimited(" ")).isTrue();
    }
}
