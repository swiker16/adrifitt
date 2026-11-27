package com.adrifit.backend.privacy;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * {@code adrifit.retention.*}: how long personal data is kept (GDPR art. 5.1.e), applied every day by
 * {@link RetentionService}. 0 or less turns that step off.
 *
 * @param leadsMonths          requests that never became clients (or whose client was deleted)
 * @param emailsMonths         stored copies of the e-mails sent
 * @param formerClientsMonths  former clients: the trainer gets a task to delete them
 */
@ConfigurationProperties("adrifit.retention")
public record RetentionProperties(
        @DefaultValue("12") int leadsMonths,
        @DefaultValue("12") int emailsMonths,
        @DefaultValue("12") int formerClientsMonths
) {
}
