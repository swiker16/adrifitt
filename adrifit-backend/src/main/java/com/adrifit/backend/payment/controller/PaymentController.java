package com.adrifit.backend.payment.controller;

import com.adrifit.backend.payment.domain.PaymentStatus;
import com.adrifit.backend.payment.dto.PaymentDtos.BizumPaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.CardPaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.CreatePaymentRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentMethodsResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.PaymentSummaryResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.ReminderResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.RemindRequest;
import com.adrifit.backend.payment.dto.PaymentDtos.RemindResponse;
import com.adrifit.backend.payment.dto.PaymentDtos.TrainerNoteRequest;
import com.adrifit.backend.payment.service.PaymentService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PaymentController {

    private final PaymentService paymentService;
    private final com.adrifit.backend.payment.service.BankDetailsService bankDetails;

    public PaymentController(PaymentService paymentService,
                             com.adrifit.backend.payment.service.BankDetailsService bankDetails) {
        this.paymentService = paymentService;
        this.bankDetails = bankDetails;
    }

    // ── Trainer ─────────────────────────────────────────────────────────────

    @GetMapping("/api/payments")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<PaymentResponse>> findAll(@RequestParam(required = false) PaymentStatus status,
                                                         @RequestParam(required = false) Long clientId) {
        return ResponseEntity.ok(paymentService.findAll(status, clientId));
    }

    @GetMapping("/api/payments/summary")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentSummaryResponse> summary() {
        return ResponseEntity.ok(paymentService.summary());
    }

    @PostMapping("/api/payments")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> create(@Valid @RequestBody CreatePaymentRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(paymentService.create(request));
    }

    /** How clients can pay from the app (without a real gateway, only bank transfer). */
    @GetMapping("/api/payments/methods")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<PaymentMethodsResponse> methods() {
        return ResponseEntity.ok(paymentService.methods());
    }

    /** Where clients pay by bank transfer (the trainer's account). */
    @GetMapping("/api/payments/bank-details")
    @PreAuthorize("hasAnyRole('TRAINER','CLIENT')")
    public ResponseEntity<com.adrifit.backend.payment.service.BankDetailsService.BankDetails> bankDetails() {
        return ResponseEntity.ok(bankDetails.get());
    }

    @org.springframework.web.bind.annotation.PutMapping("/api/payments/bank-details")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<com.adrifit.backend.payment.service.BankDetailsService.BankDetails> updateBankDetails(
            @Valid @RequestBody com.adrifit.backend.payment.service.BankDetailsService.BankDetailsRequest request) {
        return ResponseEntity.ok(bankDetails.update(request));
    }

    /** The trainer confirms a bank transfer has arrived. */
    @PostMapping("/api/payments/{id}/transfer")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> markTransferPaid(@PathVariable Long id,
                                                            @Valid @RequestBody(required = false) TrainerNoteRequest request) {
        return ResponseEntity.ok(paymentService.markTransferPaid(id, request != null ? request.notes() : null));
    }

    /** The client says it has made the transfer. */
    @PostMapping("/api/payments/me/{id}/transfer-sent")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PaymentResponse> notifyTransfer(@PathVariable Long id) {
        return ResponseEntity.ok(paymentService.notifyMyTransfer(id));
    }

    @PostMapping("/api/payments/{id}/cash")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> markCashPaid(@PathVariable Long id,
                                                        @Valid @RequestBody(required = false) TrainerNoteRequest request) {
        return ResponseEntity.ok(paymentService.markCashPaid(id, request != null ? request.notes() : null));
    }

    /** Reminds the client of a pending charge now (push and e-mail); once per charge and day. */
    @PostMapping("/api/payments/{id}/remind")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> remind(@PathVariable Long id) {
        return ResponseEntity.ok(paymentService.remind(id));
    }

    /** "Recordar a los N": the ones that can't be reminded now come back in {@code skipped}. */
    @PostMapping("/api/payments/remind")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<RemindResponse> remindMany(@Valid @RequestBody RemindRequest request) {
        return ResponseEntity.ok(paymentService.remindMany(request.ids()));
    }

    /** Reminders the client got about a charge (automatic and manual), newest first. */
    @GetMapping("/api/payments/{id}/reminders")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<ReminderResponse>> reminders(@PathVariable Long id) {
        return ResponseEntity.ok(paymentService.reminders(id));
    }

    @PostMapping("/api/payments/{id}/cancel")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> cancel(@PathVariable Long id) {
        return ResponseEntity.ok(paymentService.cancel(id));
    }

    @PostMapping("/api/payments/{id}/refund")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<PaymentResponse> refund(@PathVariable Long id) {
        return ResponseEntity.ok(paymentService.refund(id));
    }

    @GetMapping("/api/clients/{clientId}/payments")
    @PreAuthorize("hasRole('TRAINER')")
    public ResponseEntity<List<PaymentResponse>> findForClient(@PathVariable Long clientId) {
        return ResponseEntity.ok(paymentService.findForClient(clientId));
    }

    // ── Client ──────────────────────────────────────────────────────────────

    @GetMapping("/api/payments/me")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<List<PaymentResponse>> findMine() {
        return ResponseEntity.ok(paymentService.findMine());
    }

    @PostMapping("/api/payments/me/{id}/card")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PaymentResponse> payWithCard(@PathVariable Long id,
                                                       @Valid @RequestBody CardPaymentRequest request) {
        return ResponseEntity.ok(paymentService.payMineWithCard(id, request));
    }

    @PostMapping("/api/payments/me/{id}/bizum")
    @PreAuthorize("hasRole('CLIENT')")
    public ResponseEntity<PaymentResponse> payWithBizum(@PathVariable Long id,
                                                        @Valid @RequestBody BizumPaymentRequest request) {
        return ResponseEntity.ok(paymentService.payMineWithBizum(id, request));
    }
}
