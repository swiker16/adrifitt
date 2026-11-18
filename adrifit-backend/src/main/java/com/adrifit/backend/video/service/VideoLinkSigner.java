package com.adrifit.backend.video.service;

import com.adrifit.backend.common.security.JwtProperties;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

/**
 * Signs short-lived video URLs. A {@code <video>} element cannot send the Authorization
 * header, and the long-lived JWT must not travel in URLs (logs, history), so the API hands
 * out an HMAC-signed link that only opens one video for a limited time.
 */
@Component
public class VideoLinkSigner {

    static final Duration TTL = Duration.ofHours(3);

    private final SecretKeySpec key;
    private final Clock clock;

    public VideoLinkSigner(JwtProperties jwt, Clock clock) {
        this.clock = clock;
        // Derived from the JWT secret with a purpose prefix: stable across restarts, never equal to it.
        this.key = new SecretKeySpec(("video-link:" + jwt.getSecret()).getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    public Instant expiry() {
        return Instant.now(clock).plus(TTL);
    }

    public String sign(long videoId, long expiresEpochSecond) {
        return sign(String.valueOf(videoId), expiresEpochSecond);
    }

    /** Exercise demonstrations: another subject, so their links never open a technique video with the same id. */
    public String signExercise(long videoId, long expiresEpochSecond) {
        return sign("exercise:" + videoId, expiresEpochSecond);
    }

    public boolean isValidExercise(long videoId, long expiresEpochSecond, String signature) {
        return isValid("exercise:" + videoId, expiresEpochSecond, signature);
    }

    private String sign(String subject, long expiresEpochSecond) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            byte[] sig = mac.doFinal((subject + ":" + expiresEpochSecond).getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(sig);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    public boolean isValid(long videoId, long expiresEpochSecond, String signature) {
        return isValid(String.valueOf(videoId), expiresEpochSecond, signature);
    }

    private boolean isValid(String subject, long expiresEpochSecond, String signature) {
        if (signature == null || Instant.now(clock).getEpochSecond() > expiresEpochSecond) {
            return false;
        }
        return MessageDigest.isEqual(sign(subject, expiresEpochSecond).getBytes(StandardCharsets.UTF_8),
                signature.getBytes(StandardCharsets.UTF_8));
    }
}
