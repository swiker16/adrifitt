package com.adrifit.backend.common.exception;

/**
 * Too many attempts in a short time (login, password checks). Mapped to HTTP 429; the message says
 * how long to wait. No Retry-After header: HTTP clients such as Apache HttpClient 5 would sleep that
 * long and retry the request on their own.
 */
public class TooManyRequestsException extends RuntimeException {

    public TooManyRequestsException(String message) {
        super(message);
    }
}
