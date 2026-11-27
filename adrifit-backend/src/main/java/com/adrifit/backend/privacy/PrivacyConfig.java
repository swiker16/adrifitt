package com.adrifit.backend.privacy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;

@Configuration
@EnableConfigurationProperties({LegalProperties.class, RetentionProperties.class})
public class PrivacyConfig {

    private static final Logger log = LoggerFactory.getLogger(PrivacyConfig.class);

    private final LegalProperties legal;

    public PrivacyConfig(LegalProperties legal) {
        this.legal = legal;
    }

    /** The privacy policy and the legal notice must say who is responsible for the data. */
    @EventListener(ApplicationReadyEvent.class)
    public void warnIfNotConfigured() {
        if (!legal.configured()) {
            log.warn("GDPR: the data controller is not configured (LEGAL_OWNER_NAME, LEGAL_TAX_ID, LEGAL_ADDRESS, "
                    + "LEGAL_EMAIL). /privacidad and /aviso-legal show it as pending: set them before real clients use the app.");
        }
    }
}
