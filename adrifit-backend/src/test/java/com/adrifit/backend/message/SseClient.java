package com.adrifit.backend.message;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;

/**
 * A real Server-Sent Events reader for the tests: opens {@code GET /api/messages/stream} over HTTP, as
 * the browser's EventSource does, and parses the text stream into events ({@code event:} +
 * {@code data:} lines, a blank line ends each one).
 */
final class SseClient implements AutoCloseable {

    record Event(String name, String data) {
    }

    private static final HttpClient HTTP = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(5))
            .build();

    /** Marks the end of the stream in the queue. */
    private static final Event END = new Event("__end__", "");

    private final BlockingQueue<Event> events = new LinkedBlockingQueue<>();
    private final int status;
    private final String contentType;
    private final InputStream body;
    private volatile boolean ended;

    private SseClient(HttpResponse<InputStream> response) {
        this.status = response.statusCode();
        this.contentType = response.headers().firstValue("Content-Type").orElse("");
        this.body = response.body();
        Thread reader = new Thread(this::read, "sse-test-reader");
        reader.setDaemon(true);
        reader.start();
    }

    static SseClient open(int port, String ticket) {
        HttpRequest request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api/messages/stream?ticket="
                        + (ticket == null ? "" : ticket)))
                .header("Accept", "text/event-stream")
                .GET().build();
        try {
            return new SseClient(HTTP.send(request, HttpResponse.BodyHandlers.ofInputStream()));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    int status() {
        return status;
    }

    String contentType() {
        return contentType;
    }

    /** The next event called {@code name} (skipping the others, e.g. pings) within 5 s. */
    Event next(String name) {
        return next(e -> e.name().equals(name), "event '" + name + "'");
    }

    /** The next event called {@code name} whose data contains {@code text}. */
    Event next(String name, String text) {
        return next(e -> e.name().equals(name) && e.data().contains(text), "event '" + name + "' with " + text);
    }

    Event next(Predicate<Event> wanted, String what) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        List<String> seen = new ArrayList<>();
        try {
            while (true) {
                long left = deadline - System.nanoTime();
                Event e = left > 0 ? events.poll(left, TimeUnit.NANOSECONDS) : null;
                if (e == null) {
                    throw new AssertionError("No " + what + " in 5 s; got " + seen);
                }
                if (e == END) {
                    events.add(END);
                    throw new AssertionError("The stream ended before " + what + "; got " + seen);
                }
                if (wanted.test(e)) {
                    return e;
                }
                seen.add(e.name() + " " + e.data());
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new AssertionError(ex);
        }
    }

    /** Nothing matching arrives for {@code millis} (the other events are consumed). */
    void expectNone(String name, long millis) {
        long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(millis);
        try {
            while (true) {
                long left = deadline - System.nanoTime();
                if (left <= 0) {
                    return;
                }
                Event e = events.poll(left, TimeUnit.NANOSECONDS);
                if (e != null && e.name().equals(name)) {
                    throw new AssertionError("Unexpected event '" + name + "': " + e.data());
                }
                if (e == END) {
                    events.add(END);
                    return;
                }
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
    }

    boolean ended() {
        return ended;
    }

    /** Waits up to 5 s for the server to end the stream. */
    boolean awaitEnd() {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        try {
            while (System.nanoTime() < deadline) {
                Event e = events.poll(100, TimeUnit.MILLISECONDS);
                if (e == END || ended) {
                    return true;
                }
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        }
        return false;
    }

    private void read() {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(body, StandardCharsets.UTF_8))) {
            String name = "message";
            StringBuilder data = null;
            String line;
            while ((line = in.readLine()) != null) {
                if (line.isEmpty()) {
                    if (data != null) {
                        events.add(new Event(name, data.toString()));
                    }
                    name = "message";
                    data = null;
                } else if (line.startsWith("event:")) {
                    name = value(line, 6);
                } else if (line.startsWith("data:")) {
                    data = data == null ? new StringBuilder() : data.append('\n');
                    data.append(value(line, 5));
                }
                // "id:", "retry:" and ":" comments are not used by the app
            }
        } catch (IOException closed) {
            // closed by the test or by the server
        } finally {
            ended = true;
            events.add(END);
        }
    }

    private static String value(String line, int from) {
        String v = line.substring(from);
        return v.startsWith(" ") ? v.substring(1) : v;
    }

    @Override
    public void close() {
        try {
            body.close();
        } catch (IOException ignored) {
            // already closed
        }
    }
}
