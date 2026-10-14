package com.adrifit.backend.bugreport;

import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.TooManyRequestsException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import com.adrifit.backend.common.storage.ImageFiles;
import com.adrifit.backend.email.service.EmailAttachment;
import com.adrifit.backend.email.service.EmailSender;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

/**
 * "Reportar un error": a trainer or a client describes what went wrong and it reaches the people who
 * maintain the app by email (adrifit.bug-reports.email), with who sent it, the screen, the device and
 * an optional screenshot. Sent straight away, not through the outbox: the trainer's "Emails" section
 * is for mail to clients. Every report is also written to the server log, so none is lost when the
 * email can't be sent or no address is configured.
 */
@Service
public class BugReportService {

    private static final Logger log = LoggerFactory.getLogger("app.bug-reports");
    static final int MAX_PER_USER_PER_HOUR = 10;
    private static final long MAX_SCREENSHOT_BYTES = 8L * 1024 * 1024;
    private static final DateTimeFormatter WHEN = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");
    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");

    /** What the app on the phone or the browser sends besides the description (all optional). */
    public record Context(String page, String userAgent, String screen, String standalone, String lastError) {
    }

    private final EmailSender sender;
    private final UserRepository userRepository;
    private final ClientRepository clientRepository;
    private final Clock clock;
    private final String from;
    private final List<String> recipients;
    private final SlidingWindowLimiter perUser;

    public BugReportService(EmailSender sender, UserRepository userRepository, ClientRepository clientRepository, Clock clock,
                            @Value("${adrifit.mail.from:AdriFitt <no-reply@adrifitt.app>}") String from,
                            @Value("${adrifit.bug-reports.email:}") String recipients) {
        this.sender = sender;
        this.userRepository = userRepository;
        this.clientRepository = clientRepository;
        this.clock = clock;
        this.from = from;
        this.recipients = Arrays.stream(recipients.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
        this.perUser = new SlidingWindowLimiter(MAX_PER_USER_PER_HOUR, Duration.ofHours(1), 10_000, clock);
    }

    public void report(String description, Context context, MultipartFile screenshot) {
        String text = description == null ? "" : description.trim();
        if (text.length() < 5) {
            throw new BusinessException("Cuenta un poco qué ha pasado para poder arreglarlo.");
        }
        if (text.length() > 4000) {
            throw new BusinessException("La descripción no puede superar los 4000 caracteres.");
        }
        EmailAttachment image = screenshot == null || screenshot.isEmpty() ? null : attachment(screenshot);

        String username = SecurityUtils.getCurrentUsername();
        if (!perUser.tryAcquire(username)) {
            throw new TooManyRequestsException("Has enviado muchos reportes seguidos. Inténtalo dentro de un rato.");
        }
        User user = userRepository.findByUsername(username).orElseThrow(() -> new BusinessException("Usuario no encontrado"));
        String who = reporter(user);
        String when = clock.instant().atZone(MADRID).format(WHEN);

        // Always in the log (searchable, and the only copy if the email fails or no address is set).
        log.atWarn()
                .addKeyValue("source", "bug-report")
                .addKeyValue("user.name", username)
                .addKeyValue("url.path", clip(context.page(), 300))
                .addKeyValue("user_agent.original", clip(context.userAgent(), 400))
                .log("Bug report from {} on {} [{}]: {}{}", who, clip(context.page(), 300), clip(context.userAgent(), 400),
                        text.replace('\r', ' '), context.lastError() == null || context.lastError().isBlank()
                                ? "" : "\nLast app error: " + clip(context.lastError(), 2600));

        if (recipients.isEmpty()) {
            log.warn("Bug report not emailed: set BUG_REPORTS_EMAIL (adrifit.bug-reports.email) to receive them");
            return;
        }
        String subject = "[AdriFitt] Error reportado por " + username + ": " + oneLine(text, 70);
        String html = html(who, user, when, text, context, image != null);
        List<EmailAttachment> attachments = image == null ? List.of() : List.of(image);
        List<String> failed = new ArrayList<>();
        for (String to : recipients) {
            try {
                sender.deliver(from, to, user.getEmail(), subject, html, attachments);
            } catch (RuntimeException e) {
                log.error("Bug report from {} could not be emailed to {}: {}", username, to, e.getMessage(), e);
                failed.add(to);
            }
        }
        if (failed.size() == recipients.size()) {
            throw new BusinessException("No se ha podido enviar el reporte ahora mismo. Inténtalo de nuevo en un rato.");
        }
    }

    private EmailAttachment attachment(MultipartFile file) {
        String type = ImageFiles.detectType(file, MAX_SCREENSHOT_BYTES);
        try {
            return new EmailAttachment("captura" + ImageFiles.extension(type), type, file.getBytes());
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer la imagen");
        }
    }

    private String reporter(User user) {
        String role = switch (user.getRole()) {
            case TRAINER -> user.isSandbox() ? "entrenador (cuenta de pruebas)" : "entrenador";
            default -> user.isSandbox() ? "cliente (cuenta de pruebas)" : "cliente";
        };
        String name = clientRepository.findByUserId(user.getId())
                .map(c -> c.getFirstName() + " " + c.getLastName() + " · ")
                .orElse("");
        return name + user.getUsername() + " (" + role + ")";
    }

    private static String html(String who, User user, String when, String text, Context c, boolean screenshot) {
        StringBuilder rows = new StringBuilder();
        row(rows, "Enviado por", who);
        row(rows, "Email", user.getEmail() == null ? "—" : user.getEmail() + " (responder a este correo le contesta)");
        row(rows, "Fecha", when + " (hora de España)");
        row(rows, "Página", clip(c.page(), 300));
        row(rows, "Navegador", clip(c.userAgent(), 400));
        row(rows, "Tamaño de pantalla", clip(c.screen(), 60));
        row(rows, "App instalada", "true".equalsIgnoreCase(c.standalone()) ? "Sí" : "No (navegador)");
        if (screenshot) {
            row(rows, "Captura", "Adjunta");
        }
        String lastError = c.lastError() == null || c.lastError().isBlank() ? ""
                : "<h3 style=\"font-size:14px;margin:20px 0 6px\">Último error registrado en la app</h3>"
                + "<pre style=\"white-space:pre-wrap;word-break:break-word;background:#f3f4f6;border-radius:8px;padding:10px;"
                + "font-size:12px;margin:0\">" + EmailTemplates.esc(clip(c.lastError(), 2600)) + "</pre>";
        return "<!doctype html><html><body style=\"font-family:Arial,Helvetica,sans-serif;color:#111827;margin:0;padding:20px\">"
                + "<h2 style=\"font-size:18px;margin:0 0 12px\">Error reportado desde la app</h2>"
                + "<div style=\"background:#fff7ed;border-left:4px solid #FF7A1A;border-radius:8px;padding:12px 14px;margin:0 0 16px;"
                + "line-height:1.5\">" + EmailTemplates.esc(text).replace("\n", "<br>") + "</div>"
                + "<table cellpadding=\"6\" cellspacing=\"0\" style=\"border-collapse:collapse;font-size:13px\">" + rows + "</table>"
                + lastError
                + "</body></html>";
    }

    private static void row(StringBuilder rows, String label, String value) {
        rows.append("<tr><td style=\"color:#6B7280;vertical-align:top;white-space:nowrap\">").append(EmailTemplates.esc(label))
                .append("</td><td>").append(EmailTemplates.esc(value)).append("</td></tr>");
    }

    private static String oneLine(String s, int max) {
        String line = s.replaceAll("\\s+", " ").trim();
        return line.length() > max ? line.substring(0, max - 1) + "…" : line;
    }

    private static String clip(String s, int max) {
        if (s == null || s.isBlank()) {
            return "—";
        }
        String v = s.replace('\r', ' ');
        return v.length() > max ? v.substring(0, max) : v;
    }
}
