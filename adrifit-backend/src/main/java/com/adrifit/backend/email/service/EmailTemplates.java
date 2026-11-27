package com.adrifit.backend.email.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;

/**
 * HTML bodies for every transactional email. Kept in code (no template engine) because they are
 * short; every user-provided value goes through {@link #esc(String)}.
 */
@Component
public class EmailTemplates {

    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private final String publicUrl;

    public EmailTemplates(@Value("${adrifit.public-url:http://localhost:4200}") String publicUrl) {
        this.publicUrl = publicUrl.endsWith("/") ? publicUrl.substring(0, publicUrl.length() - 1) : publicUrl;
    }

    public String welcome(String firstName, String username, String temporaryPassword, String planName) {
        return layout("¡Bienvenido/a a AdriFitt!",
                p("Hola " + esc(firstName) + ",")
                        + p("Tu entrenador ha creado tu cuenta" + (planName != null ? " con el plan <strong>" + esc(planName) + "</strong>" : "") + ".")
                        + box("Usuario: <strong>" + esc(username) + "</strong><br>Contraseña temporal: <strong>" + esc(temporaryPassword) + "</strong>")
                        + p("Por seguridad, te pediremos que cambies la contraseña la primera vez que entres.")
                        + button("Entrar en mi área", publicUrl + "/login")
                        + p("<strong>📲 Llévala en el móvil:</strong> descarga la app de AdriFitt y tendrás tu rutina, tu dieta "
                                + "y el chat con tu entrenador en la pantalla de inicio, con avisos al momento.")
                        + button("Descargar la app", publicUrl + "/app"));
    }

    public String passwordReset(String firstName, String username, String temporaryPassword) {
        return layout("Tu contraseña se ha restablecido",
                p("Hola " + esc(firstName) + ",")
                        + p("Tu entrenador ha restablecido tu contraseña de acceso.")
                        + box("Usuario: <strong>" + esc(username) + "</strong><br>Nueva contraseña temporal: <strong>" + esc(temporaryPassword) + "</strong>")
                        + button("Entrar", publicUrl + "/login"));
    }

    public String paymentDue(String firstName, String concept, BigDecimal amount, LocalDate dueDate) {
        return layout("Tienes un pago pendiente",
                p("Hola " + esc(firstName) + ",")
                        + p("Se ha generado un nuevo cobro en tu cuenta:")
                        + box(esc(concept) + "<br>Importe: <strong>" + money(amount) + "</strong><br>Vencimiento: " + date(dueDate))
                        + p("Puedes pagarlo con tarjeta o Bizum desde tu área privada.")
                        + button("Pagar ahora", publicUrl + "/client/subscription"));
    }

    /** The trainer pressed "Recordar" in Cobros (PAYMENT_DUE e-mail, next to the push notification). */
    public String paymentReminder(String firstName, String concept, BigDecimal amount, LocalDate dueDate, boolean overdue) {
        return layout(overdue ? "Tienes un pago vencido" : "Recordatorio de pago",
                p("Hola " + esc(firstName) + ",")
                        + p(overdue ? "Te recordamos que este pago ya ha vencido:" : "Te recordamos que tienes este pago pendiente:")
                        + box(esc(concept) + "<br>Importe: <strong>" + money(amount) + "</strong><br>Vencimiento: " + date(dueDate))
                        + p("Puedes pagarlo desde tu área privada. Si ya has hecho la transferencia, avísalo desde la app "
                        + "y se confirmará en cuanto llegue. Si ya está pagado, ignora este mensaje.")
                        + button("Ver mis pagos", publicUrl + "/client/subscription"));
    }

    public String paymentReceipt(String firstName, String concept, BigDecimal amount, String methodLabel, String reference) {
        return layout("Pago recibido. ¡Gracias!",
                p("Hola " + esc(firstName) + ",")
                        + p("Hemos registrado correctamente tu pago.")
                        + box(esc(concept) + "<br>Importe: <strong>" + money(amount) + "</strong><br>Método: " + esc(methodLabel)
                        + (reference != null ? "<br>Referencia: " + esc(reference) : ""))
                        + button("Ver mis pagos", publicUrl + "/client/subscription"));
    }

    public String subscriptionChanged(String firstName, String headline, String detail) {
        return layout(headline,
                p("Hola " + esc(firstName) + ",")
                        + p(esc(detail))
                        + button("Ver mi suscripción", publicUrl + "/client/subscription"));
    }

    public String reportFeedback(String firstName, String feedback) {
        return layout("Tu entrenador ha revisado tu seguimiento",
                p("Hola " + esc(firstName) + ",")
                        + p("Ya tienes el feedback de tu último seguimiento:")
                        + box(esc(feedback).replace("\n", "<br>"))
                        + button("Ver mi seguimiento", publicUrl + "/client/report?ver=anteriores"));
    }

    public String reviewReminder(String firstName, LocalDate reviewDate) {
        return layout("Toca revisión",
                p("Hola " + esc(firstName) + ",")
                        + p("Tu próxima revisión es el <strong>" + date(reviewDate) + "</strong>. "
                        + "Envía tu seguimiento (peso, medidas, sensaciones y fotos) para que tu entrenador pueda ajustar tu plan.")
                        + button("Enviar seguimiento", publicUrl + "/client/report"));
    }

    /** "Recordar" from Seguimientos: the review date has passed (or is near) and the check-in hasn't arrived. */
    public String reviewNudge(String firstName, LocalDate reviewDate, boolean overdue) {
        String when = overdue
                ? "Tu revisión tocaba el <strong>" + date(reviewDate) + "</strong> y todavía no nos ha llegado tu seguimiento."
                : "Tu próxima revisión es el <strong>" + date(reviewDate) + "</strong>.";
        return layout("Tu entrenador espera tu seguimiento",
                p("Hola " + esc(firstName) + ",")
                        + p(when + " Envía tu peso, medidas, sensaciones y fotos: solo te llevará un par de minutos "
                        + "y así tu entrenador podrá ajustar tu plan.")
                        + button("Enviar seguimiento", publicUrl + "/client/report"));
    }

    // ── New client intake ───────────────────────────────────────────────────

    /** To the person who filled in the contact form. */
    public String leadReceived(String firstName) {
        return layout("¡Hemos recibido tu solicitud!",
                p("Hola " + esc(firstName) + ",")
                        + p("Gracias por querer entrenar con AdriFitt. Adri revisará tu mensaje personalmente y, si encaja, "
                        + "te enviaremos un cuestionario para conocerte mejor y preparar tu plan.")
                        + p("Normalmente respondemos en 24-48 horas."));
    }

    /**
     * To the trainer: a new contact request arrived. Only the name and the plan (GDPR data minimisation): contact
     * details and objective are read in the app, so they don't stay in mailboxes and in the outbox.
     */
    public String leadNotification(String name, String email, String phone, String objective, String planName) {
        return layout("Nueva solicitud de " + esc(name),
                box("<strong>" + esc(name) + "</strong>"
                        + (planName != null ? "<br>Plan que le interesa: <strong>" + esc(planName) + "</strong>" : ""))
                        + p("Sus datos de contacto y su objetivo están en la app.")
                        + button("Revisar solicitud", publicUrl + "/trainer/leads"));
    }

    /** To the prospect: the trainer wants to know more (questionnaire link). */
    public String questionnaireInvite(String firstName, String link, LocalDate expiresOn, String message) {
        return layout("Tu cuestionario inicial",
                p("Hola " + esc(firstName) + ",")
                        + p("He revisado tu solicitud y, antes de prepararte el plan, necesito conocerte un poco mejor. "
                        + "Te llevará unos 5 minutos: salud, experiencia, horarios y alimentación.")
                        + personalMessage(message)
                        + button("Rellenar el cuestionario", link)
                        + p("<span style=\"color:#6B7280;font-size:13px\">El enlace es personal y caduca el " + date(expiresOn) + ".</span>"));
    }

    /** To the prospect: questionnaire received. */
    public String questionnaireReceived(String firstName) {
        return layout("Cuestionario recibido",
                p("Hola " + esc(firstName) + ",")
                        + p("Gracias por completar el cuestionario. Adri lo revisará y te escribiremos muy pronto con la respuesta."));
    }

    /**
     * To the trainer: a questionnaire is ready to review. No health data in the e-mail (GDPR art. 9 and data
     * minimisation): the app highlights injuries and medical conditions.
     */
    public String questionnaireCompletedNotification(String name, boolean healthFlag) {
        return layout(esc(name) + " ha completado el cuestionario",
                p("Ya puedes revisar sus respuestas y decidir si lo aceptas como cliente. Las respuestas de salud solo se "
                        + "ven en la app.")
                        + button("Revisar cuestionario", publicUrl + "/trainer/leads"));
    }

    /** To the prospect: not accepted (after the request or after the questionnaire). */
    public String leadRejected(String firstName, String message) {
        return layout("Sobre tu solicitud en AdriFitt",
                p("Hola " + esc(firstName) + ",")
                        + p("Muchas gracias por tu interés y por el tiempo que has dedicado. Lo sentimos, pero en este momento "
                        + "no podemos acompañarte en tu proceso.")
                        + personalMessage(message)
                        + p("Te deseamos lo mejor en tu objetivo. Si tu situación cambia, estaremos encantados de volver a hablar."));
    }

    /** To the new client: account ready, choose a password. */
    public String accountActivation(String firstName, String username, String planName, String link, LocalDate expiresOn,
                                    String message) {
        return layout("¡Bienvenido/a a AdriFitt!",
                p("Hola " + esc(firstName) + ",")
                        + p("Adri ha revisado tu cuestionario y <strong>ya formas parte de AdriFitt</strong>"
                        + (planName != null ? " con el plan <strong>" + esc(planName) + "</strong>" : "") + ". 🎉")
                        + personalMessage(message)
                        + p("Activa tu cuenta eligiendo tu contraseña. Tu usuario es:")
                        + box("<strong>" + esc(username) + "</strong>")
                        + button("Activar mi cuenta", link)
                        + p("<span style=\"color:#6B7280;font-size:13px\">El enlace caduca el " + date(expiresOn) + ".</span>")
                        + p("<strong>📲 Llévala en el móvil:</strong> después de activarla, instala la app desde tu móvil.")
                        + button("Descargar la app", publicUrl + "/app"));
    }

    /**
     * Activation of a client the trainer brought in with an import (Clientes › Importar): he was already
     * a client, so instead of "Adri ha revisado tu cuestionario" it tells him his things are waiting in the app.
     */
    public String importedAccountActivation(String firstName, String username, String planName, String link,
                                            LocalDate expiresOn, String message) {
        return layout("¡Ya tienes tu cuenta en AdriFitt!",
                p("Hola " + esc(firstName) + ",")
                        + p("Adri ha pasado tu seguimiento a <strong>AdriFitt</strong>, su nueva app"
                        + (planName != null ? " (plan <strong>" + esc(planName) + "</strong>)" : "")
                        + ": ahí tienes tu rutina, tu dieta y todo lo de tu plan, y podrás registrar tus entrenos y hablar con Adri. 🎉")
                        + personalMessage(message)
                        + p("Activa tu cuenta eligiendo tu contraseña. Tu usuario es:")
                        + box("<strong>" + esc(username) + "</strong>")
                        + button("Activar mi cuenta", link)
                        + p("<span style=\"color:#6B7280;font-size:13px\">El enlace caduca el " + date(expiresOn) + ".</span>")
                        + p("<strong>📲 Llévala en el móvil:</strong> después de activarla, instala la app desde tu móvil.")
                        + button("Descargar la app", publicUrl + "/app"));
    }

    /** Someone who is already a client used the contact form. */
    public String alreadyClient(String firstName) {
        return layout("Ya tienes cuenta en AdriFitt",
                p("Hola " + esc(firstName) + ",")
                        + p("Hemos recibido una solicitud con tu email, pero ya tienes una cuenta. Entra en tu área para hablar con tu entrenador.")
                        + button("Entrar en mi área", publicUrl + "/login"));
    }

    /** "¿Has olvidado tu contraseña?": link to choose a new one (valid for one hour). */
    public String passwordResetLink(String firstName, String username, String link) {
        return layout("Restablece tu contraseña",
                p("Hola " + esc(firstName) + ",")
                        + p("Hemos recibido una petición para cambiar la contraseña de tu cuenta de AdriFitt "
                                + "(usuario <strong>" + esc(username) + "</strong>).")
                        + button("Elegir una contraseña nueva", link)
                        + p("El enlace sirve una sola vez y caduca en 1 hora.")
                        + p("Si no lo has pedido tú, ignora este email: tu contraseña no cambia."));
    }

    // ── GDPR (RGPD) ─────────────────────────────────────────────────────────

    /** To the client: his request to delete his data was received (art. 12.3: answer within one month). */
    public String deletionRequestReceived(String firstName, LocalDate deadline) {
        return layout("Hemos recibido tu solicitud de supresión",
                p("Hola " + esc(firstName) + ",")
                        + p("Hemos recibido tu petición para eliminar tu cuenta y tus datos personales de AdriFitt.")
                        + p("Tu entrenador la tramitará como máximo el <strong>" + date(deadline) + "</strong> y te avisaremos "
                        + "por email cuando esté hecha. Hasta entonces tu cuenta sigue activa.")
                        + p("Antes de que se borre puedes descargar una copia de tus datos desde "
                        + "<em>Ajustes → Privacidad y datos</em> en la app.")
                        + p("<span style=\"color:#6B7280;font-size:13px\">Si no has sido tú, responde a este email o escribe a tu entrenador.</span>"));
    }

    /** To the trainer: a client asked to delete his data. */
    public String deletionRequestNotification(String clientName, String reason, LocalDate deadline) {
        return layout(esc(clientName) + " ha pedido borrar sus datos",
                p("Un cliente ha ejercido su <strong>derecho de supresión</strong> (art. 17 RGPD) desde la app.")
                        + box("Plazo legal para atenderla: <strong>" + date(deadline) + "</strong> (un mes)."
                        + (reason != null && !reason.isBlank() ? "<br>Ha indicado un motivo: lo tienes en la tarea." : ""))
                        + p("Cancela su suscripción si la tiene, guarda fuera de la app los datos de facturación que debas conservar "
                        + "por ley y elimina el cliente desde su ficha: se borran todos sus datos, fotos y archivos.")
                        + button("Ver tareas", publicUrl + "/trainer/tasks"));
    }

    /** To the client: his account and data were deleted. */
    public String accountDeleted(String firstName) {
        return layout("Tu cuenta se ha eliminado",
                p("Hola " + esc(firstName) + ",")
                        + p("Hemos eliminado tu cuenta de AdriFitt junto con tus datos personales, fotos y archivos.")
                        + p("Las facturas se conservan en la contabilidad durante el tiempo que exige la ley, solo para ese fin.")
                        + p("Gracias por haber entrenado con nosotros."));
    }

    public String link(String path) {
        return publicUrl + path;
    }

    private String personalMessage(String message) {
        if (message == null || message.isBlank()) {
            return "";
        }
        return "<div style=\"border-left:4px solid #e5e7eb;padding:6px 0 6px 14px;margin:0 0 16px;color:#374151;font-style:italic;line-height:1.6\">"
                + esc(message.trim()).replace("\n", "<br>") + "<br><span style=\"font-style:normal;color:#6B7280\">— Adri</span></div>";
    }

    public String custom(String firstName, String body) {
        return custom(firstName, null, body);
    }

    public static final String VAR_NAME = "{nombre}";
    public static final String VAR_PLAN = "{plan}";
    public static final String VAR_LINK = "{enlace}";

    /**
     * An e-mail the trainer writes. The variables {nombre}, {plan} and {enlace} are replaced for each client
     * (after escaping the text, so they can't inject html). When the trainer greets with {nombre} himself
     * there is no automatic "Hola X," on top.
     */
    public String custom(String firstName, String planName, String body) {
        String text = body == null ? "" : body;
        String html = esc(text).replace("\n", "<br>")
                .replace(VAR_NAME, esc(firstName))
                .replace(VAR_PLAN, esc(planOrDefault(planName)))
                .replace(VAR_LINK, "<a href=\"" + esc(publicUrl + "/login") + "\" style=\"color:#FF7A1A;font-weight:bold\">"
                        + esc(publicUrl.replaceFirst("^https?://", "")) + "</a>");
        boolean greets = text.contains(VAR_NAME);
        return layout(null,
                (greets ? "" : p("Hola " + esc(firstName) + ","))
                        + p(html)
                        + button("Abrir AdriFitt", publicUrl + "/login"),
                "Recibes este email porque entrenas con Adri en AdriFitt.");
    }

    /** The subject of a custom e-mail with its variables replaced (plain text, not html). */
    public String customSubject(String firstName, String planName, String subject) {
        return (subject == null ? "" : subject)
                .replace(VAR_NAME, firstName == null ? "" : firstName)
                .replace(VAR_PLAN, planOrDefault(planName))
                .replace(VAR_LINK, publicUrl + "/login");
    }

    private static String planOrDefault(String planName) {
        return planName == null || planName.isBlank() ? "tu plan" : planName;
    }

    // ── building blocks ─────────────────────────────────────────────────────

    private String layout(String title, String content) {
        return layout(title, content, "Este es un mensaje automático de AdriFitt.");
    }

    private String layout(String title, String content, String footer) {
        return "<!doctype html><html><body style=\"margin:0;background:#f5f7fa;font-family:Arial,Helvetica,sans-serif;color:#111827\">"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"padding:24px 12px\"><tr><td align=\"center\">"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" style=\"max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden\">"
                + "<tr><td style=\"background:#080B0F;padding:20px 28px;font-size:22px;font-weight:800;color:#ffffff\">"
                + "<img src=\"" + publicUrl + "/brand/logo-96.png\" width=\"44\" height=\"44\" alt=\"\" style=\"vertical-align:middle;margin-right:10px;border:0\">"
                + "Adri<span style=\"color:#FF7A1A\">Fitt</span></td></tr>"
                + "<tr><td style=\"padding:28px\">"
                + (title != null ? "<h1 style=\"font-size:20px;margin:0 0 16px\">" + esc(title) + "</h1>" : "")
                + content
                + "</td></tr>"
                + "<tr><td style=\"padding:16px 28px;background:#f9fafb;color:#6B7280;font-size:12px\">" + esc(footer) + "</td></tr>"
                + "</table></td></tr></table></body></html>";
    }

    private String p(String html) {
        return "<p style=\"margin:0 0 14px;line-height:1.5\">" + html + "</p>";
    }

    private String box(String html) {
        return "<div style=\"background:#fff7ed;border-left:4px solid #FF7A1A;border-radius:8px;padding:14px 16px;margin:0 0 16px;line-height:1.6\">"
                + html + "</div>";
    }

    private String button(String label, String url) {
        return "<p style=\"margin:20px 0 0\"><a href=\"" + esc(url) + "\" style=\"display:inline-block;background:#FF7A1A;color:#ffffff;"
                + "text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px\">" + esc(label) + "</a></p>";
    }

    public static String esc(String value) {
        return value == null ? "" : HtmlUtils.htmlEscape(value);
    }

    public static String money(BigDecimal amount) {
        return amount == null ? "—" : amount.setScale(2, RoundingMode.HALF_UP).toPlainString().replace('.', ',') + " €";
    }

    private static String date(LocalDate date) {
        return date == null ? "—" : date.format(DATE);
    }
}
