package com.adrifit.backend.message.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.common.exception.TooManyRequestsException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

/** Tickets to open the message stream: single use, 30 seconds, bounded. */
class StreamTicketsTest {

    /** A clock the test moves forward. */
    private static final class MovingClock extends Clock {
        private Instant now = Instant.parse("2026-10-09T10:00:00Z");

        void advance(Duration d) {
            now = now.plus(d);
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private final MovingClock clock = new MovingClock();
    private final StreamTickets tickets = new StreamTickets(clock);

    @Test
    void aTicketWorksOnce_forItsHolder() {
        StreamTickets.Issued issued = tickets.issue(7L, 3);
        assertThat(issued.expiresAt()).isEqualTo(clock.instant().plusSeconds(30));
        assertThat(tickets.consume(issued.ticket())).contains(new StreamTickets.Holder(7L, 3));
        assertThat(tickets.consume(issued.ticket())).isEmpty();
        assertThat(tickets.consume(null)).isEmpty();
        assertThat(tickets.consume("")).isEmpty();
        assertThat(tickets.consume("x".repeat(500))).isEmpty();
    }

    @Test
    void expiresAfter30Seconds_andExpiredOnesAreForgotten() {
        String late = tickets.issue(1L, 0).ticket();
        String inTime = tickets.issue(2L, 0).ticket();
        clock.advance(Duration.ofSeconds(29));
        assertThat(tickets.consume(inTime)).isPresent();
        clock.advance(Duration.ofSeconds(1));
        assertThat(tickets.consume(late)).isEmpty();

        tickets.issue(3L, 0);
        clock.advance(Duration.ofSeconds(31));
        tickets.issue(4L, 0);   // cleans the expired ones up
        assertThat(tickets.size()).isEqualTo(1);
    }

    @Test
    void tooManyPending_isRefused() {
        for (int i = 0; i < StreamTickets.MAX_PENDING; i++) {
            tickets.issue(i, 0);
        }
        assertThatThrownBy(() -> tickets.issue(1L, 0)).isInstanceOf(TooManyRequestsException.class);
        clock.advance(Duration.ofSeconds(31));
        assertThat(tickets.issue(1L, 0).ticket()).isNotBlank();
    }
}
