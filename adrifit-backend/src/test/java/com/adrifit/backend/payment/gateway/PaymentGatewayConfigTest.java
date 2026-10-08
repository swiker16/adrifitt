package com.adrifit.backend.payment.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.payment.domain.PaymentMethod;
import java.time.Clock;
import org.junit.jupiter.api.Test;

/** The simulated gateway (fake payments marked as paid) never starts outside the local and test profiles. */
class PaymentGatewayConfigTest {

    private static final Clock CLOCK = Clock.systemUTC();

    private static PaymentGateway select(String mode, String... profiles) {
        return PaymentGatewayConfig.select(mode, profiles, CLOCK);
    }

    @Test
    void defaultIsTransferOnly_withoutCardOrBizum() {
        for (String mode : new String[] {null, "", "  ", "transfer", "TRANSFER"}) {
            PaymentGateway gateway = select(mode);
            assertThat(gateway).as(mode).isInstanceOf(TransferOnlyPaymentGateway.class);
            assertThat(gateway.mode()).isEqualTo("transfer");
            for (PaymentMethod method : PaymentMethod.values()) {
                assertThat(gateway.supports(method)).isFalse();
            }
        }
    }

    @Test
    void testMode_onlyInLocalOrTestProfiles() {
        assertThat(select("test", "local")).isInstanceOf(TestPaymentGateway.class);
        assertThat(select("Test ", "test")).isInstanceOf(TestPaymentGateway.class);
        assertThat(select("test", "s3", "local")).isInstanceOf(TestPaymentGateway.class);
        assertThat(select("test", "local").supports(PaymentMethod.CARD)).isTrue();
        assertThat(select("test", "local").supports(PaymentMethod.TRANSFER)).isFalse();

        assertThatThrownBy(() -> select("test"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("PAYMENTS_MODE=test");
        assertThatThrownBy(() -> select("test", "prod"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("'local' or 'test' profile");
    }

    @Test
    void unknownMode_stopsTheStartUp() {
        assertThatThrownBy(() -> select("stripe", "local"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("Unknown PAYMENTS_MODE 'stripe'");
    }
}
