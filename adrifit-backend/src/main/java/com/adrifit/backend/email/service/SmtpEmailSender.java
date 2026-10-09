package com.adrifit.backend.email.service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;

/**
 * Real delivery through SMTP (spring.mail.* settings). Enabled with MAIL_MODE=smtp.
 */
@Component
@ConditionalOnProperty(name = "adrifit.mail.mode", havingValue = "smtp")
public class SmtpEmailSender implements EmailSender {

    private final JavaMailSender mailSender;

    public SmtpEmailSender(JavaMailSender mailSender) {
        this.mailSender = mailSender;
    }

    @Override
    public void deliver(String from, String to, String subject, String htmlBody) {
        try {
            MimeMessage message = mailSender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(message, true, "UTF-8");
            helper.setFrom(from);
            helper.setTo(to);
            helper.setSubject(subject);
            // Text + HTML: an HTML-only mail looks like a newsletter to Gmail (Promotions tab).
            helper.setText(PlainText.of(htmlBody), htmlBody);
            mailSender.send(message);
        } catch (MessagingException e) {
            throw new IllegalStateException("Could not build email: " + e.getMessage(), e);
        }
    }

    @Override
    public String mode() {
        return "smtp";
    }
}
