package com.adrifit.backend.landing;

import com.adrifit.backend.common.settings.AppSetting;
import com.adrifit.backend.common.settings.AppSettingRepository;
import com.adrifit.backend.common.space.SpaceContext;
import com.adrifit.backend.payment.domain.PaymentMethod;
import com.adrifit.backend.payment.service.PaymentService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.Clock;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Open spots of the month shown on the public landing ("Plazas abiertas en octubre · quedan 4").
 *
 * <p>The trainer says how many spots are left (Ajustes); every website request he accepts afterwards
 * takes one, so the number on the landing goes down by itself. The number only applies to the month in
 * which it was set (Spanish time): from the 1st of the next month the landing shows no count until the
 * trainer sets it again, so an old "quedan 4" never stays on the web. Without a number the landing
 * just says the spots are open.
 *
 * <p>Like the plans, it is shared by the real and the test space (the landing is the same for
 * everybody): the test trainer can read it but not change it, and only real accepted requests count.
 * Stored in {@code app_settings} (no table of its own).
 */
@Service
@Transactional(readOnly = true)
public class LandingAvailabilityService {

    static final String SPOTS = "landing.spots.open";
    static final String SET_AT = "landing.spots.set-at";

    /** What the landing needs: open spots of this month (null = not set) and how people can pay. */
    public record PublicAvailability(Integer openSpots, List<PaymentMethod> paymentMethods) {
    }

    /**
     * For the trainer: spots left now, the number he set, the website requests accepted since then and
     * when he set it (all null / 0 when not set or set in a previous month).
     */
    public record TrainerAvailability(Integer openSpots, Integer setTo, long acceptedSince, Instant setAt) {
    }

    /** {@code openSpots} null = don't show a count on the landing. */
    public record AvailabilityRequest(
            @Min(value = 0, message = "Las plazas no pueden ser negativas")
            @Max(value = 99, message = "Como mucho 99 plazas") Integer openSpots) {
    }

    private record Setting(int spots, Instant setAt) {
    }

    private final AppSettingRepository settings;
    private final JdbcTemplate jdbc;
    private final SpaceContext space;
    private final PaymentService payments;
    private final Clock clock;

    public LandingAvailabilityService(AppSettingRepository settings, JdbcTemplate jdbc, SpaceContext space,
                                      PaymentService payments, Clock clock) {
        this.settings = settings;
        this.jdbc = jdbc;
        this.space = space;
        this.payments = payments;
        this.clock = clock;
    }

    public PublicAvailability publicView() {
        List<PaymentMethod> methods = payments.methods().methods().stream()
                .filter(m -> m != PaymentMethod.CASH).toList();
        return new PublicAvailability(trainerView().openSpots(), methods);
    }

    public TrainerAvailability trainerView() {
        Setting s = currentSetting();
        if (s == null) {
            return new TrainerAvailability(null, null, 0, null);
        }
        long accepted = acceptedSince(s.setAt());
        return new TrainerAvailability((int) Math.max(0, s.spots() - accepted), s.spots(), accepted, s.setAt());
    }

    @Transactional
    public TrainerAvailability update(AvailabilityRequest request) {
        space.requireRealTrainer();
        if (request == null || request.openSpots() == null) {
            settings.deleteById(SPOTS);
            settings.deleteById(SET_AT);
        } else {
            Instant now = Instant.now(clock);
            save(SPOTS, String.valueOf(request.openSpots()), now);
            save(SET_AT, now.toString(), now);
        }
        return trainerView();
    }

    /** The stored number, only if it was set this month. */
    private Setting currentSetting() {
        String spots = value(SPOTS);
        String setAt = value(SET_AT);
        if (spots == null || setAt == null) {
            return null;
        }
        try {
            Instant at = Instant.parse(setAt);
            if (!YearMonth.from(at.atZone(clock.getZone())).equals(YearMonth.now(clock))) {
                return null;
            }
            return new Setting(Integer.parseInt(spots), at);
        } catch (DateTimeParseException | NumberFormatException e) {
            return null;
        }
    }

    /**
     * Real website requests accepted since the number was set. Plain SQL: the same count for every
     * caller, whatever the trainer's space filter.
     */
    private long acceptedSince(Instant since) {
        Long n = jdbc.queryForObject("SELECT COUNT(*) FROM leads WHERE sandbox = FALSE AND status = 'ACCEPTED' "
                + "AND decided_at >= ?", Long.class, since.atOffset(ZoneOffset.UTC));
        return n == null ? 0 : n;
    }

    private String value(String key) {
        return settings.findById(key).map(AppSetting::getValue).filter(v -> !v.isBlank()).orElse(null);
    }

    private void save(String key, String value, Instant now) {
        AppSetting s = settings.findById(key).orElseGet(AppSetting::new);
        s.setKey(key);
        s.setValue(value);
        s.setUpdatedAt(now);
        settings.save(s);
    }
}
