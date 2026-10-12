package com.adrifit.backend.common;

import com.adrifit.backend.common.security.IpKeys;
import com.adrifit.backend.common.security.SlidingWindowLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.Duration;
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
    /** IPs remembered at most by that limit (memory bound). */
    private static final int MAX_IPS = 10_000;

    public record ClientError(@Size(max = 600) String message, @Size(max = 2100) String stack, @Size(max = 300) String url,
                              @Size(max = 64) String at, @Size(max = 400) String userAgent) {
    }

    private final SlidingWindowLimiter perIp;

    public ClientErrorController(Clock clock) {
        this.perIp = new SlidingWindowLimiter(MAX_PER_IP_PER_HOUR, Duration.ofHours(1), MAX_IPS, clock);
    }

    /** IP: the connection's, or the one the reverse proxy reports (server.forward-headers-strategy); IPv6 per /64. */
    @PostMapping("/api/public/client-errors")
    public ResponseEntity<Void> report(@RequestBody ClientError e, HttpServletRequest request) {
        if (perIp.tryAcquire(IpKeys.of(request.getRemoteAddr()))) {
            // ERROR: a screen crashed on someone's phone. Separate fields in the JSON logs (source=frontend).
            log.atError()
                    .addKeyValue("source", "frontend")
                    .addKeyValue("url.path", clip(e.url(), 300))
                    .addKeyValue("user_agent.original", clip(e.userAgent(), 400))
                    .log("App error on {} [{}]: {}\n{}", clip(e.url(), 300), clip(e.userAgent(), 400), clip(e.message(), 600),
                            clip(e.stack(), 2100));
        }
        return ResponseEntity.noContent().build();
    }

    private static String clip(String s, int max) {
        if (s == null) {
            return "-";
        }
        String oneLine = s.replace('\r', ' ');
        return oneLine.length() > max ? oneLine.substring(0, max) : oneLine;
    }
}
