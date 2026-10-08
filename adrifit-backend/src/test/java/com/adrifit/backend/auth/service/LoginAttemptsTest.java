package com.adrifit.backend.auth.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.support.TestClock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;

/** Failed passwords per username (5) and per IP (20) in 15 minutes. */
class LoginAttemptsTest {

    private final TestClock clock = new TestClock();
    private final LoginAttempts attempts = new LoginAttempts(clock);

    private void fail(String username, boolean known, String ip) {
        attempts.failed(attempts.start(username, known, ip));
    }

    private void succeed(String username, String ip) {
        attempts.succeeded(attempts.start(username, true, ip));
    }

    private void assertAllowed(String username, boolean known, String ip) {
        assertThatCode(() -> attempts.succeeded(attempts.start(username, known, ip))).doesNotThrowAnyException();
    }

    private void assertBlocked(String username, boolean known, String ip) {
        assertThatThrownBy(() -> attempts.start(username, known, ip)).isInstanceOf(TooManyRequestsException.class);
    }

    @Test
    void fiveFailuresBlockTheUsername_forFifteenMinutes() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            fail("ana", true, "1.1.1.1");
        }

        // Also from another IP and whatever the case: the account is what is protected.
        assertThatThrownBy(() -> attempts.start(" ANA ", true, "2.2.2.2"))
                .isInstanceOf(TooManyRequestsException.class)
                .hasMessage("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
        assertAllowed("luis", true, "1.1.1.1");

        clock.advance(Duration.ofMinutes(14).plusSeconds(30));
        assertThatThrownBy(() -> attempts.start("ana", true, "1.1.1.1")).hasMessageContaining("Espera 1 minuto y");
        clock.advance(Duration.ofSeconds(30));
        assertAllowed("ana", true, "1.1.1.1");
    }

    @Test
    void aCorrectPasswordClearsTheUsername_butNotTheIpFailures() {
        for (int i = 0; i < 4; i++) {
            fail("ana", true, "1.1.1.1");
        }
        succeed("ana", "1.1.1.1");
        for (int i = 0; i < 4; i++) {
            fail("ana", true, "1.1.1.1");
        }
        assertAllowed("ana", true, "1.1.1.1");

        // 8 failures from that IP so far: 12 more (other usernames) block the IP for everyone.
        for (int i = 0; i < 12; i++) {
            fail("user" + i, false, "1.1.1.1");
        }
        assertBlocked("ana", true, "1.1.1.1");
        assertAllowed("ana", true, "3.3.3.3");
    }

    @Test
    void successfulLogins_dontUseUpTheIpBudget() {
        // A gym or an office behind one IP: many people signing in fine never block it.
        for (int i = 0; i < 100; i++) {
            succeed("user" + i, "1.1.1.1");
        }
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_IP; i++) {
            fail("nobody" + i, false, "1.1.1.1");
        }
        assertBlocked("user0", true, "1.1.1.1");
    }

    @Test
    void checksInProgressAlreadyCount_soParallelRequestsCantGetPastTheLimit() {
        // Five passwords still being checked: a sixth isn't even looked at.
        List<LoginAttempts.Attempt> inProgress = new ArrayList<>();
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            inProgress.add(attempts.start("ana", true, "10.0.0." + i));
        }
        assertBlocked("ana", true, "10.0.0.9");

        // One of them was the right one: the account starts from zero.
        attempts.succeeded(inProgress.get(0));
        assertAllowed("ana", true, "10.0.0.9");
    }

    @Test
    void aRefusedIp_doesNotCountAgainstTheUsername() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_IP; i++) {
            fail("nobody" + i, false, "1.1.1.1");
        }
        for (int i = 0; i < 10; i++) {
            assertBlocked("ana", true, "1.1.1.1");
        }
        // Refused before the password was checked: "ana" from elsewhere still has her 5 tries.
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            fail("ana", true, "2.2.2.2");
        }
        assertBlocked("ana", true, "3.3.3.3");
    }

    @Test
    void parallelAttempts_neverGoPastEitherLimit() throws Exception {
        assertThat(startInParallel(50, i -> "ana", i -> "10.0." + i + ".1")).isEqualTo(LoginAttempts.MAX_FAILURES_PER_USERNAME);
        assertThat(startInParallel(50, i -> "user" + i, i -> "1.1.1.1")).isEqualTo(LoginAttempts.MAX_FAILURES_PER_IP);
    }

    /** Starts {@code n} attempts at once (none of them finishes) and returns how many were let through. */
    private int startInParallel(int n, java.util.function.IntFunction<String> username,
                                java.util.function.IntFunction<String> ip) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Boolean>> results = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                int k = i;
                Callable<Boolean> task = () -> {
                    go.await();
                    try {
                        attempts.start(username.apply(k), true, ip.apply(k));
                        return true;
                    } catch (TooManyRequestsException e) {
                        return false;
                    }
                };
                results.add(pool.submit(task));
            }
            go.countDown();
            int allowed = 0;
            for (Future<Boolean> result : results) {
                allowed += result.get() ? 1 : 0;
            }
            return allowed;
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void aBlockedAccount_staysBlocked_whateverTheNumberOfMadeUpUsernames() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            fail("adri", true, "1.1.1.1");
        }
        // A flood of usernames that don't exist, from many IPs: they never push the account out.
        for (int i = 0; i < 20_000; i++) {
            fail("x" + i, false, "10." + (i / 65_536) + "." + (i / 256 % 256) + "." + (i % 256));
        }
        assertBlocked("adri", true, "2.2.2.2");
    }

    @Test
    void madeUpUsernames_getTheSameAnswers_asRealOnes() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            fail("nadie", false, "1.1.1.1");
        }
        assertThatThrownBy(() -> attempts.start("nadie", false, "2.2.2.2"))
                .isInstanceOf(TooManyRequestsException.class)
                .hasMessage("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
    }

    @Test
    void ipv6_countsPerSlash64() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_IP; i++) {
            fail("nobody" + i, false, "2001:db8:1:2:" + Integer.toHexString(i + 1) + "::1");
        }
        // Another address of the same /64 is blocked too; the next /64 is not.
        assertBlocked("ana", true, "2001:db8:1:2:ffff:ffff:ffff:fffe");
        assertAllowed("ana", true, "2001:db8:1:3::1");
    }
}
