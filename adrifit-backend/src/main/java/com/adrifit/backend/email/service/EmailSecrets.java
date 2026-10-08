package com.adrifit.backend.email.service;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What must never be kept in the stored copy of an e-mail (the outbox the trainer reads): the links
 * that let someone in (choose a new password, activate the account, fill in the questionnaire) and
 * temporary passwords. The e-mail itself goes out complete; only the copy in email_messages hides
 * them. Also used by V20 to clean the copies stored before.
 */
public final class EmailSecrets {

    public static final String HIDDEN_LINK = "[enlace oculto]";
    public static final String HIDDEN_PASSWORD = "[contraseña oculta]";

    /** Public pages that take a personal token in the path (see the Angular routes). */
    private static final String TOKEN_URL = "(?:https?://[^\\s\"'<>]*)?/(?:restablecer|activar|cuestionario)/[A-Za-z0-9_-]+";
    private static final Pattern TOKEN_LINK = Pattern.compile(TOKEN_URL);
    /** The template buttons: {@code <a href="...">Label</a>}. */
    private static final Pattern TOKEN_ANCHOR = Pattern.compile(
            "<a\\b[^>]*\\bhref=\"" + TOKEN_URL + "\"[^>]*>(.*?)</a>", Pattern.DOTALL | Pattern.CASE_INSENSITIVE);
    /** "Contraseña temporal: <strong>…</strong>" of the welcome and password-reset e-mails. */
    private static final Pattern TEMPORARY_PASSWORD = Pattern.compile(
            "(contrase(?:ñ|&ntilde;)a temporal:\\s*<strong>)[^<]*(</strong>)", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private EmailSecrets() {
    }

    /** The html to store: token links and temporary passwords replaced (the rest unchanged). */
    public static String hide(String html) {
        if (html == null || html.isEmpty()) {
            return html;
        }
        String out = TOKEN_ANCHOR.matcher(html).replaceAll(m -> Matcher.quoteReplacement(
                "<span style=\"color:#6B7280\">" + m.group(1) + ": " + HIDDEN_LINK + "</span>"));
        out = TOKEN_LINK.matcher(out).replaceAll(Matcher.quoteReplacement(HIDDEN_LINK));
        return TEMPORARY_PASSWORD.matcher(out).replaceAll("$1" + Matcher.quoteReplacement(HIDDEN_PASSWORD) + "$2");
    }

    /** Token links in an e-mail (test mode logs them, as the stored copy no longer has them). */
    public static List<String> links(String html) {
        List<String> links = new ArrayList<>();
        if (html != null) {
            Matcher m = TOKEN_LINK.matcher(html);
            while (m.find()) {
                if (!links.contains(m.group())) {
                    links.add(m.group());
                }
            }
        }
        return links;
    }
}
