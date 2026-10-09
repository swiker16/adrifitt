package com.adrifit.backend.common.library;

import java.util.Locale;

/** A client who has a template active right now, as a library card shows it (avatar with the initials). */
public record AssignedClient(Long clientId, String initials) {

    static AssignedClient of(AssigneeRow row) {
        String initials = (first(row.firstName()) + first(row.lastName())).toUpperCase(Locale.ROOT);
        return new AssignedClient(row.clientId(), initials.isEmpty() ? "?" : initials);
    }

    private static String first(String s) {
        if (s == null || s.isBlank()) return "";
        String t = s.strip();
        return t.substring(0, t.offsetByCodePoints(0, 1));
    }
}
