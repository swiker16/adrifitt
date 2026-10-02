package com.adrifit.backend.common;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Size;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * Errors of the app on people's phones (the ones that show "Algo ha fallado"), written to the server
 * log with the screen and the device so they can be fixed. Nothing is stored; rate limited per IP.
 */
@RestController
public class ClientErrorController {

    private static final Logger log = LoggerFactory.getLogger("app.client-errors");
    private static final int MAX_PER_IP_PER_HOUR = 30;

    public record ClientError(@Size(max = 600) String message, @Size(max = 2100) String stack, @Size(max = 300) String url,
                              @Size(max = 64) String at, @Size(max = 400) String userAgent) {
    }

    private final Map<String, Deque<Instant>> seen = new ConcurrentHashMap<>();

    @PostMapping("/api/public/client-errors")
    public ResponseEntity<Void> report(@RequestBody ClientError e, HttpServletRequest request) {
        String ip = clientIp(request);
        if (allowed(ip)) {
            log.warn("App error on {} [{}]: {}\n{}", clip(e.url(), 300), clip(e.userAgent(), 400), clip(e.message(), 600),
                    clip(e.stack(), 2100));
        }
        return ResponseEntity.noContent().build();
    }

    private boolean allowed(String ip) {
        Instant now = Instant.now();
        Deque<Instant> times = seen.computeIfAbsent(ip, k -> new ArrayDeque<>());
        synchronized (times) {
            while (!times.isEmpty() && times.peekFirst().isBefore(now.minus(Duration.ofHours(1)))) {
                times.pollFirst();
            }
            if (times.size() >= MAX_PER_IP_PER_HOUR) {
                return false;
            }
            times.addLast(now);
            return true;
        }
    }

    private static String clip(String s, int max) {
        if (s == null) {
            return "-";
        }
        String oneLine = s.replace('\r', ' ');
        return oneLine.length() > max ? oneLine.substring(0, max) : oneLine;
    }

    private static String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        return forwarded != null && !forwarded.isBlank() ? forwarded.split(",")[0].trim() : request.getRemoteAddr();
    }
}
