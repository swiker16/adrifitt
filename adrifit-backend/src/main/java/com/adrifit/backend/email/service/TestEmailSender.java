package com.adrifit.backend.email.service;

import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedDeque;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Test mode: nothing leaves the server. The email is only logged; its content stays in the outbox
 * table, where the trainer can read it from the "Emails" section. The outbox copy hides the links
 * that let someone in (EmailSecrets), so they are written to the server log instead, and the last
 * messages are kept in memory complete (the test suite follows their links).
 */
@Component
@ConditionalOnProperty(name = "adrifit.mail.mode", havingValue = "test", matchIfMissing = true)
public class TestEmailSender implements EmailSender {

    private static final Logger log = LoggerFactory.getLogger(TestEmailSender.class);
    private static final int KEPT = 50;

    /** A message as it would have been sent. */
    public record Delivered(String to, String subject, String htmlBody) {
    }

    private final Deque<Delivered> recent = new ConcurrentLinkedDeque<>();

    @Override
    public void deliver(String from, String to, String subject, String htmlBody) {
        List<String> links = EmailSecrets.links(htmlBody);
        if (links.isEmpty()) {
            log.info("[MAIL TEST MODE] to={} subject=\"{}\" (not sent, stored in outbox)", to, subject);
        } else {
            log.info("[MAIL TEST MODE] to={} subject=\"{}\" (not sent, stored in outbox without its links) links={}",
                    to, subject, links);
        }
        recent.addFirst(new Delivered(to, subject, htmlBody));
        while (recent.size() > KEPT) {
            recent.pollLast();
        }
    }

    /** Last messages delivered in this run, newest first. */
    public List<Delivered> recent() {
        return new ArrayList<>(recent);
    }

    public void clear() {
        recent.clear();
    }

    @Override
    public String mode() {
        return "test";
    }
}
