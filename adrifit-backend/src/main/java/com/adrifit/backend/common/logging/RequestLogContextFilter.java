package com.adrifit.backend.common.logging;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Gives every request an id that goes into all its log lines (field "requestId" in the JSON logs) and
 * back to the browser in the X-Request-Id header, so an error seen on a phone can be found in the log.
 * Behind Cloudflare the id is the CF-Ray of the request (the same one its dashboard shows); behind an
 * AWS load balancer, its X-Amzn-Trace-Id; otherwise a new one.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLogContextFilter extends OncePerRequestFilter {

    public static final String REQUEST_ID = "requestId";
    public static final String HEADER = "X-Request-Id";
    private static final String[] INCOMING = {"CF-Ray", "X-Amzn-Trace-Id", HEADER};
    /** Only plain ids are taken from headers: nothing that could forge or break a log line. */
    private static final Pattern SAFE = Pattern.compile("[A-Za-z0-9=;:._-]{1,128}");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String id = requestId(request);
        MDC.put(REQUEST_ID, id);
        response.setHeader(HEADER, id);
        try {
            chain.doFilter(request, response);
        } finally {
            MDC.remove(REQUEST_ID);
        }
    }

    static String requestId(HttpServletRequest request) {
        for (String name : INCOMING) {
            String value = request.getHeader(name);
            if (value != null && SAFE.matcher(value).matches()) {
                return value;
            }
        }
        return UUID.randomUUID().toString();
    }
}
