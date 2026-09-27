package com.adrifit.backend.common.exception;

/** A third-party service (e.g. Open Food Facts) is down or answered with an error. */
public class ExternalServiceException extends RuntimeException {

    public ExternalServiceException(String message) {
        super(message);
    }
}
