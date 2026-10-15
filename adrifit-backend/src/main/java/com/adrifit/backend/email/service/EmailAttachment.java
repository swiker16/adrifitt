package com.adrifit.backend.email.service;

/** A file sent with an email (e.g. the screenshot of a bug report). */
public record EmailAttachment(String filename, String contentType, byte[] data) {
}
