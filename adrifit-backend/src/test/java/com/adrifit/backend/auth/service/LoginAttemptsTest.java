package com.adrifit.backend.auth.service;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.support.TestClock;
import java.time.Duration;
import org.junit.jupiter.api.Test;

/** Failed passwords per username (5) and per IP (20) in 15 minutes. */
class LoginAttemptsTest {

    private final TestClock clock = new TestClock();
    private final LoginAttempts attempts = new LoginAttempts(clock);

    @Test
    void fiveFailuresBlockTheUsername_forFifteenMinutes() {
        for (int i = 0; i < LoginAttempts.MAX_FAILURES_PER_USERNAME; i++) {
            assertThatCode(() -> attempts.checkAllowed("ana", "1.1.1.1")).doesNotThrowAnyException();
            attempts.failed("ana", "1.1.1.1");
        }

        // Also from another IP and whatever the case: the account is what is protected.
        assertThatThrownBy(() -> attempts.checkAllowed(" ANA ", "2.2.2.2"))
                .isInstanceOf(TooManyRequestsException.class)
                .hasMessage("Demasiados intentos fallidos. Espera 15 minutos y vuelve a intentarlo.");
        assertThatCode(() -> attempts.checkAllowed("luis", "1.1.1.1")).doesNotThrowAnyException();

        clock.advance(Duration.ofMinutes(14).plusSeconds(30));
        assertThatThrownBy(() -> attempts.checkAllowed("ana", "1.1.1.1")).hasMessageContaining("Espera 1 minuto y");
        clock.advance(Duration.ofSeconds(30));
        assertThatCode(() -> attempts.checkAllowed("ana", "1.1.1.1")).doesNotThrowAnyException();
    }

    @Test
    void aCorrectPasswordClearsTheUsername_butNotTheIp() {
        for (int i = 0; i < 4; i++) {
            attempts.failed("ana", "1.1.1.1");
        }
        attempts.succeeded("ana");
        for (int i = 0; i < 4; i++) {
            attempts.failed("ana", "1.1.1.1");
        }
        assertThatCode(() -> attempts.checkAllowed("ana", "1.1.1.1")).doesNotThrowAnyException();

        // 8 failures from that IP so far: 12 more (other usernames) block the IP for everyone.
        for (int i = 0; i < 12; i++) {
            attempts.failed("user" + i, "1.1.1.1");
        }
        attempts.succeeded("ana");
        assertThatThrownBy(() -> attempts.checkAllowed("ana", "1.1.1.1")).isInstanceOf(TooManyRequestsException.class);
        assertThatCode(() -> attempts.checkAllowed("ana", "3.3.3.3")).doesNotThrowAnyException();
    }
}
