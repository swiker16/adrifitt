package com.adrifit.backend.payment.gateway;

import com.adrifit.backend.payment.domain.PaymentMethod;
import java.math.BigDecimal;

/**
 * No payment provider (PAYMENTS_MODE=transfer, the default): clients pay by bank transfer and the
 * trainer confirms it, or the trainer registers cash. Card and Bizum are refused before they get here
 * (PaymentService checks {@link #supports}).
 */
public class TransferOnlyPaymentGateway implements PaymentGateway {

    public static final String MODE = "transfer";

    @Override
    public boolean supports(PaymentMethod method) {
        return false;
    }

    @Override
    public GatewayResult chargeCard(CardDetails card, BigDecimal amount, String currency, String description) {
        throw new IllegalStateException("No card gateway configured (PAYMENTS_MODE=transfer)");
    }

    @Override
    public GatewayResult chargeBizum(String phone, BigDecimal amount, String currency, String description) {
        throw new IllegalStateException("No Bizum gateway configured (PAYMENTS_MODE=transfer)");
    }

    @Override
    public GatewayResult refund(String providerReference, BigDecimal amount, String currency) {
        throw new IllegalStateException("No gateway configured to refund through (PAYMENTS_MODE=transfer)");
    }

    @Override
    public String mode() {
        return MODE;
    }
}
