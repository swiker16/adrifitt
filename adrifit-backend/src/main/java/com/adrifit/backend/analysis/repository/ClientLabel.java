package com.adrifit.backend.analysis.repository;

/** Name and active plan of a client, as the trainer's list of analyses shows them. */
public interface ClientLabel {

    Long getClientId();

    String getFirstName();

    String getLastName();

    /** Null when the client has no active plan. */
    String getPlanName();
}
