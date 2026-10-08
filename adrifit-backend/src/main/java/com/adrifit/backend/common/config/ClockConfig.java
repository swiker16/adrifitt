package com.adrifit.backend.common.config;

import java.time.Clock;
import java.time.ZoneId;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Business time. Every "today" of the app (renewals, due dates, reminders, reviews, expiry of links)
 * is the date in Spain, whatever the time zone of the server: services inject this {@link Clock} and
 * call {@code LocalDate.now(clock)} / {@code Instant.now(clock)}, never {@code now()} without it.
 */
@Configuration
public class ClockConfig {

    /** Zone of the business, also used by the scheduled jobs ({@code @Scheduled(zone = ...)}). */
    public static final String ZONE = "Europe/Madrid";
    public static final ZoneId ZONE_ID = ZoneId.of(ZONE);

    @Bean
    public Clock clock() {
        return Clock.system(ZONE_ID);
    }
}
