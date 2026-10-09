package com.adrifit.backend.payment.dto;

import com.adrifit.backend.payment.domain.PaymentMethod;
import com.adrifit.backend.payment.domain.PaymentReminder;
import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.plan.domain.BillingPeriod;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Request/response records of the payment API. */
public final class PaymentDtos {

    private PaymentDtos() {
    }

    public record PaymentResponse(
            Long id,
            Long clientId,
            String clientName,
            Long subscriptionId,
            String concept,
            BigDecimal amount,
            String currency,
            PaymentStatus status,
            PaymentMethod method,
            LocalDate dueDate,
            LocalDate periodStart,
            LocalDate periodEnd,
            Instant paidAt,
            Instant refundedAt,
            String providerReference,
            String cardBrand,
            String cardLast4,
            String bizumPhone,
            int failedAttempts,
            String lastFailureReason,
            String trainerNotes,
            boolean overdue,
            Instant createdAt,
            /** The client said it made the transfer (still pending until the trainer confirms). */
            Instant transferNotifiedAt,
            /** Last failed online attempt (card / Bizum), with {@code failedAttempts} and {@code lastFailureReason}. */
            Instant lastAttemptAt,
            /** Plan of the subscription behind a renewal charge (null for a charge created by hand). */
            String planName,
            BillingPeriod billingPeriod,
            /** Latest reminder the client got about this charge (only for pending charges). */
            Instant lastReminderAt,
            Boolean lastReminderAutomatic,
            /** The trainer already reminded it today: "Recordar" is refused until tomorrow. */
            boolean remindedToday
    ) {
    }

    public record CreatePaymentRequest(
            @NotNull(message = "El cliente es obligatorio") Long clientId,
            @NotNull(message = "El importe es obligatorio")
            @DecimalMin(value = "0.01", message = "El importe debe ser mayor que 0") BigDecimal amount,
            @NotBlank(message = "El concepto es obligatorio") @Size(max = 300) String concept,
            LocalDate dueDate
    ) {
    }

    public record CardPaymentRequest(
            @NotBlank(message = "El número de tarjeta es obligatorio") @Size(max = 30) String cardNumber,
            @NotNull @Min(1) @Max(12) Integer expMonth,
            @NotNull @Min(0) @Max(2100) Integer expYear,
            @NotBlank(message = "El CVC es obligatorio") @Size(max = 4) String cvc,
            @NotBlank(message = "El titular es obligatorio") @Size(max = 100) String holderName
    ) {
    }

    public record BizumPaymentRequest(
            @NotBlank(message = "El teléfono es obligatorio") @Size(max = 20) String phone
    ) {
    }

    public record TrainerNoteRequest(@Size(max = 500) String notes) {
    }

    /** How clients can pay from the app (card and Bizum only with a real gateway; transfer always). */
    public record PaymentMethodsResponse(String gatewayMode, java.util.List<PaymentMethod> methods) {
    }

    public record PaymentSummaryResponse(
            long pendingCount,
            BigDecimal pendingAmount,
            long overdueCount,
            BigDecimal overdueAmount,
            long paidThisMonthCount,
            BigDecimal paidThisMonthAmount,
            String gatewayMode,
            /** Pending charges whose transfer the client already announced (to confirm). */
            long transferNotifiedCount,
            BigDecimal transferNotifiedAmount,
            /** Days since the due date of the oldest overdue charge (0 without overdue charges). */
            long oldestOverdueDays
    ) {
    }

    /** "Recordar a los N": the charges to remind now. */
    public record RemindRequest(
            @NotEmpty(message = "Selecciona al menos un cobro")
            @Size(max = 200, message = "Como máximo 200 cobros a la vez") List<@NotNull Long> ids
    ) {
    }

    /** Charges reminded now and the ones left out, with the reason. */
    public record RemindResponse(List<PaymentResponse> reminded, List<SkippedReminder> skipped) {
    }

    public record SkippedReminder(Long id, String reason) {
    }

    /** A reminder in the history of a charge. */
    public record ReminderResponse(Long id, Instant sentAt, boolean automatic, PaymentReminder.Channel channel, String title) {
    }
}
