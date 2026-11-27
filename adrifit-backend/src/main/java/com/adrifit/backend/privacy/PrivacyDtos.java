package com.adrifit.backend.privacy;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;

public final class PrivacyDtos {

    private PrivacyDtos() {
    }

    /**
     * Public data for /privacidad, /aviso-legal and /cookies. {@code configured} false: the controller's
     * details are still missing (the pages say so).
     */
    public record LegalInfo(
            boolean configured,
            String ownerName,
            String taxId,
            String address,
            String email,
            String phone,
            String privacyVersion,
            String hostingProvider,
            String emailProvider,
            int minimumAge,
            int leadsRetentionMonths,
            int emailsRetentionMonths,
            int formerClientsRetentionMonths
    ) {
    }

    /** The client accepts the privacy policy and gives explicit consent for his health data (art. 9.2.a). */
    public record AcceptRequest(
            @AssertTrue(message = "Tienes que aceptar la política de privacidad para usar la app") boolean acceptPrivacy,
            @AssertTrue(message = "Necesitamos tu consentimiento para tratar tus datos de salud") boolean healthConsent
    ) {
    }

    public record DeletionRequest(@Size(max = 1000, message = "Escribe el motivo en menos de 1000 caracteres") String reason) {
    }

    /** What the client agreed to and whether he asked to delete his data. */
    public record PrivacyStatus(
            String currentVersion,
            String acceptedVersion,
            Instant acceptedAt,
            Instant healthConsentAt,
            boolean accepted,
            Instant deletionRequestedAt,
            /* One month after the request (GDPR art. 12.3). */
            LocalDate deletionDeadline
    ) {
    }
}
