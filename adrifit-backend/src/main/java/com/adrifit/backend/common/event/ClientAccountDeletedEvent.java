package com.adrifit.backend.common.event;

/**
 * Published once a client and his user are gone (after {@link ClientDeletedEvent} and every module's
 * cleanup), only when the client had asked to delete his data: he is told by e-mail (GDPR art. 12.3).
 */
public record ClientAccountDeletedEvent(String email, String firstName) {
}
