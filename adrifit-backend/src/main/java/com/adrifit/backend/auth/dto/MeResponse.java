package com.adrifit.backend.auth.dto;

import com.adrifit.backend.user.domain.Role;

public record MeResponse(
        Long userId,
        String username,
        String email,
        Role role,
        boolean mustChangePassword,
        Long clientId,
        String firstName,
        String lastName,
        /* Registered passkeys: the app offers to create one when 0. */
        long passkeys,
        /* GDPR: false for a client who hasn't accepted the current privacy policy (the app asks before anything else). */
        boolean privacyAccepted,
        /* GDPR: when the client asked to delete his data (null = never). */
        java.time.Instant deletionRequestedAt
) {
}
