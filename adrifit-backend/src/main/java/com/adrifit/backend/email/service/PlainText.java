package com.adrifit.backend.email.service;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Plain-text version of an email's HTML. Sent alongside it (multipart/alternative): mail providers
 * such as Gmail treat HTML-only mails with big buttons as newsletters and file them in Promotions.
 */
public final class PlainText {

    private static final Pattern LINK = Pattern.compile("<a\\b[^>]*href=\"([^\"]*)\"[^>]*>(.*?)</a>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern BLOCK_END = Pattern.compile("</(p|div|h[1-6]|li|tr|table)>|<br\\s*/?>", Pattern.CASE_INSENSITIVE);
    private static final Pattern HIDDEN = Pattern.compile("<(style|head|title)\\b[^>]*>.*?</\\1>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern TAG = Pattern.compile("<[^>]+>");

    private PlainText() {
    }

    public static String of(String html) {
        if (html == null || html.isBlank()) {
            return "";
        }
        String s = HIDDEN.matcher(html).replaceAll("");
        Matcher m = LINK.matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String text = TAG.matcher(m.group(2)).replaceAll("").trim();
            String href = m.group(1).trim();
            String out = text.isEmpty() || text.equals(href) ? href : text + ": " + href;
            m.appendReplacement(sb, Matcher.quoteReplacement(out));
        }
        m.appendTail(sb);
        s = BLOCK_END.matcher(sb.toString()).replaceAll("\n");
        s = TAG.matcher(s).replaceAll("");
        s = s.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'")
                .replace("&amp;", "&");
        StringBuilder out = new StringBuilder();
        int blank = 0;
        for (String line : s.split("\n")) {
            String t = line.strip().replaceAll("[ \\t]{2,}", " ");
            if (t.isEmpty()) {
                if (++blank > 1 || out.isEmpty()) {
                    continue;
                }
            } else {
                blank = 0;
            }
            out.append(t).append('\n');
        }
        return out.toString().strip() + "\n";
    }
}
