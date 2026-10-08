package com.adrifit.backend.payment;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.TestPropertySource;

/**
 * Production without a payment gateway (PAYMENTS_MODE=transfer, the default): clients pay by bank
 * transfer only. Card and Bizum are refused and never mark anything as paid.
 */
@TestPropertySource(properties = "adrifit.payments.mode=transfer")
class TransferOnlyPaymentsIT extends AbstractIntegrationTest {

    private String trainer;
    private String client;
    private Long clientId;
    private Long paymentId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        client = login("ana", "ana12345");
        paymentId = jdbc.queryForObject("SELECT id FROM payments WHERE client_id = ?", Long.class, clientId);
    }

    @Test
    void onlyBankTransferIsOffered() {
        for (String token : new String[] {client, trainer}) {
            ResponseEntity<Map<String, Object>> methods = get("/api/payments/methods", token);
            assertThat(methods.getStatusCode()).isEqualTo(HttpStatus.OK);
            assertThat(methods.getBody()).containsEntry("gatewayMode", "transfer").containsEntry("methods", List.of("TRANSFER"));
        }
        assertThat(get("/api/payments/summary", trainer).getBody()).containsEntry("gatewayMode", "transfer");
    }

    @Test
    void cardAndBizum_areRefused_andThePaymentStaysPending() {
        Map<String, Object> card = Map.of("cardNumber", "4242 4242 4242 4242", "expMonth", 12,
                "expYear", LocalDate.now().getYear() + 2, "cvc", "123", "holderName", "Ana Test");
        ResponseEntity<Map<String, Object>> byCard = post("/api/payments/me/" + paymentId + "/card", card, client);
        assertThat(byCard.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) byCard.getBody().get("message")).contains("tarjeta no está disponible", "transferencia");

        ResponseEntity<Map<String, Object>> byBizum = post("/api/payments/me/" + paymentId + "/bizum",
                Map.of("phone", "612345678"), client);
        assertThat(byBizum.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) byBizum.getBody().get("message")).contains("Bizum no está disponible");

        assertThat(jdbc.queryForMap("SELECT status, failed_attempts, method FROM payments WHERE id = ?", paymentId))
                .containsEntry("status", "PENDING").containsEntry("failed_attempts", 0).containsEntry("method", null);
    }

    @Test
    void bankTransfer_stillWorks() {
        assertThat(post("/api/payments/me/" + paymentId + "/transfer-sent", Map.of(), client).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        ResponseEntity<Map<String, Object>> paid = post("/api/payments/" + paymentId + "/transfer", Map.of(), trainer);
        assertThat(paid.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(paid.getBody()).containsEntry("status", "PAID").containsEntry("method", "TRANSFER");
    }

    @Test
    void refundOfAnOldCardPayment_isRecordedWithoutAGateway() {
        // A card payment made back when the simulated gateway was on: there is nothing to refund through.
        jdbc.update("UPDATE payments SET status = 'PAID', method = 'CARD', paid_at = CURRENT_TIMESTAMP, "
                + "provider_reference = 'test_card_old' WHERE id = ?", paymentId);

        ResponseEntity<Map<String, Object>> refunded = post("/api/payments/" + paymentId + "/refund", Map.of(), trainer);

        assertThat(refunded.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(refunded.getBody()).containsEntry("status", "REFUNDED");
    }
}
