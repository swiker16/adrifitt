package com.adrifit.backend.payment.gateway;

import java.time.Clock;
import java.util.Arrays;
import java.util.Locale;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;

/**
 * Chooses the payment gateway from {@code adrifit.payments.mode} (PAYMENTS_MODE):
 * <ul>
 *   <li>{@code transfer} (default): no gateway, clients pay by bank transfer. Card and Bizum are refused.</li>
 *   <li>{@code test}: the simulated card/Bizum gateway. It marks fake payments as paid, so the app
 *       refuses to start with it outside the {@code local} and {@code test} profiles.</li>
 * </ul>
 * Any other value stops the start-up too, instead of silently running without the intended gateway.
 */
@Configuration
public class PaymentGatewayConfig {

    static final String TEST_MODE = "test";
    /** Profiles where the simulated gateway may run (local demo and the automated tests). */
    static final Set<String> SIMULATION_PROFILES = Set.of("local", "test");

    @Bean
    public PaymentGateway paymentGateway(@Value("${adrifit.payments.mode:" + TransferOnlyPaymentGateway.MODE + "}") String mode,
                                         Environment environment, Clock clock) {
        return select(mode, environment.getActiveProfiles(), clock);
    }

    static PaymentGateway select(String mode, String[] activeProfiles, Clock clock) {
        String value = mode == null ? "" : mode.trim().toLowerCase(Locale.ROOT);
        if (value.isEmpty() || TransferOnlyPaymentGateway.MODE.equals(value)) {
            return new TransferOnlyPaymentGateway();
        }
        if (TEST_MODE.equals(value)) {
            if (Arrays.stream(activeProfiles).noneMatch(SIMULATION_PROFILES::contains)) {
                throw new IllegalStateException("PAYMENTS_MODE=test (simulated card/Bizum gateway that approves fake payments) "
                        + "is only allowed with the 'local' or 'test' profile; active profiles: " + Arrays.toString(activeProfiles)
                        + ". Remove PAYMENTS_MODE or set PAYMENTS_MODE=transfer (bank transfers only).");
            }
            return new TestPaymentGateway(clock);
        }
        throw new IllegalStateException("Unknown PAYMENTS_MODE '" + mode + "': use 'transfer' (bank transfers only, the default) "
                + "or 'test' (simulated card/Bizum, only with the 'local' or 'test' profile).");
    }
}
