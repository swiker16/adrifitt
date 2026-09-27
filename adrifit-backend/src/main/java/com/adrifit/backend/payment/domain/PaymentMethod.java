package com.adrifit.backend.payment.domain;

public enum PaymentMethod {
    CARD,
    BIZUM,
    /** Only the trainer can register cash payments. */
    CASH,
    /** Bank transfer to the trainer's account, confirmed by the trainer when it arrives. */
    TRANSFER
}
