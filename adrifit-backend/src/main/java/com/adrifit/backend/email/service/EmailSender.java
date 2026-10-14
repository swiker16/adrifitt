package com.adrifit.backend.email.service;

import java.util.List;

/**
 * Delivery channel for emails. Selected with {@code adrifit.mail.mode} (test | smtp).
 */
public interface EmailSender {

    /**
     * Delivers the email. Throws on failure.
     */
    void deliver(String from, String to, String subject, String htmlBody);

    /**
     * Delivers the email with a Reply-To address (null = none) and attachments. Throws on failure.
     * Not stored in the outbox: used for messages to the people who run the app (bug reports).
     */
    void deliver(String from, String to, String replyTo, String subject, String htmlBody, List<EmailAttachment> attachments);

    /** "test" or "smtp". */
    String mode();
}
