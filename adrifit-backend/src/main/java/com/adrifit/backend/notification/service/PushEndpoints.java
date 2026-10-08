package com.adrifit.backend.notification.service;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Web Push endpoints the server may send to: only the browsers' push services. The endpoint comes
 * from the browser (anyone signed in can register one), so without this list the server could be
 * made to POST to any address, internal ones included (SSRF).
 */
public final class PushEndpoints {

    /** Exact hosts. FCM: Chrome, Android, Samsung Internet, Opera (Chrome also hands out jmt17). */
    private static final Set<String> HOSTS = Set.of(
            "fcm.googleapis.com",
            "jmt17.google.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com");

    /** Their subdomains: Apple (Safari), Mozilla (Firefox) and Windows Push Notification Services (Edge). */
    private static final List<String> DOMAINS = List.of(
            ".push.apple.com",
            ".push.services.mozilla.com",
            ".notify.windows.com");

    private PushEndpoints() {
    }

    /** https, default port, no user info and the host of a known push service. */
    public static boolean isAllowed(String endpoint) {
        if (endpoint == null || endpoint.isBlank()) {
            return false;
        }
        URI uri;
        try {
            uri = new URI(endpoint.trim());
        } catch (URISyntaxException e) {
            return false;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getRawUserInfo() != null
                || (uri.getPort() != -1 && uri.getPort() != 443) || uri.getHost() == null) {
            return false;
        }
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        return HOSTS.contains(host) || DOMAINS.stream().anyMatch(host::endsWith);
    }

    /** Host for the logs (never the whole endpoint: it works as a credential to reach the device). */
    static String host(String endpoint) {
        try {
            String host = new URI(endpoint.trim()).getHost();
            return host != null ? host : "?";
        } catch (URISyntaxException | RuntimeException e) {
            return "?";
        }
    }
}
