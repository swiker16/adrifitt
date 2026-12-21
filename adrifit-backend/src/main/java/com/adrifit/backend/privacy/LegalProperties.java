package com.adrifit.backend.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * {@code adrifit.legal.*}: who is responsible for the data (GDPR art. 13, LSSI art. 10) and the version of
 * the privacy policy. Shown on the public pages /privacidad, /aviso-legal and /cookies.
 *
 * @param privacyVersion change it with any substantial change of the policy texts: every client is asked to
 *                       accept the new version the next time he opens the app
 * @param minimumAge     the questionnaire (health data, a contract) is refused below this age
 */
@ConfigurationProperties("adrifit.legal")
public record LegalProperties(
        String ownerName,
        String taxId,
        String address,
        String email,
        String phone,
        @DefaultValue("2026-11") String privacyVersion,
        @DefaultValue("Hetzner Online GmbH (servidores y almacenamiento en Alemania, Unión Europea)") String hostingProvider,
        @DefaultValue("Brevo (Sendinblue SAS, Francia, Unión Europea)") String emailProvider,
        @DefaultValue("18") int minimumAge
) {

    /** The data controller is identified: name, tax id, address and e-mail. */
    public boolean configured() {
        return !blank(ownerName) && !blank(taxId) && !blank(address) && !blank(email);
    }

    private static boolean blank(String s) {
        return s == null || s.isBlank();
    }
}
