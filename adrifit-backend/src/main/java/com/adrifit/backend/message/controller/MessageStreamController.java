package com.adrifit.backend.message.controller;

import com.adrifit.backend.common.security.AppUserDetails;
import com.adrifit.backend.message.dto.MessageDtos.StreamTicketResponse;
import com.adrifit.backend.message.dto.MessageDtos.TypingRequest;
import com.adrifit.backend.message.service.MessageService;
import com.adrifit.backend.message.stream.ChatStreamHub;
import com.adrifit.backend.message.stream.StreamTickets;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.service.UserService;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Chat in real time (Server-Sent Events). The app asks for a ticket with its session and opens the
 * stream with it, because {@code EventSource} can't send the {@code Authorization} header:
 * <ol>
 *   <li>{@code POST /api/messages/stream-ticket} → {@code {ticket, expiresAt}} (single use, 30 s).</li>
 *   <li>{@code GET /api/messages/stream?ticket=…} → {@code text/event-stream} (see ChatEvents); 401
 *   with a ticket that is unknown, used, expired or of a session that has ended.</li>
 * </ol>
 * {@code POST /api/messages/typing} sends "escribiendo…" to the other side.
 */
@RestController
@RequestMapping("/api/messages")
public class MessageStreamController {

    private final StreamTickets tickets;
    private final ChatStreamHub hub;
    private final UserService userService;
    private final MessageService messageService;

    public MessageStreamController(StreamTickets tickets, ChatStreamHub hub, UserService userService,
                                   MessageService messageService) {
        this.tickets = tickets;
        this.hub = hub;
        this.userService = userService;
        this.messageService = messageService;
    }

    @PostMapping("/stream-ticket")
    @PreAuthorize("hasAnyRole('CLIENT', 'TRAINER')")
    public ResponseEntity<StreamTicketResponse> ticket(@AuthenticationPrincipal UserDetails principal) {
        User user = userService.getCurrentUser();
        int version = principal instanceof AppUserDetails app ? app.getTokenVersion() : user.getTokenVersion();
        StreamTickets.Issued issued = tickets.issue(user.getId(), version);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(new StreamTicketResponse(issued.ticket(), issued.expiresAt()));
    }

    /** Open to everyone in SecurityConfig: the ticket is the authentication. */
    @GetMapping(path = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public ResponseEntity<SseEmitter> stream(@RequestParam(required = false) String ticket) {
        return tickets.consume(ticket)
                .flatMap(hub::open)
                .map(emitter -> ResponseEntity.ok()
                        .header(HttpHeaders.CACHE_CONTROL, "no-store")
                        // nginx: deliver each event right away instead of buffering the response
                        .header("X-Accel-Buffering", "no")
                        .body(emitter))
                .orElseGet(() -> ResponseEntity.status(HttpStatus.UNAUTHORIZED).build());
    }

    @PostMapping("/typing")
    @PreAuthorize("hasAnyRole('CLIENT', 'TRAINER')")
    public ResponseEntity<Void> typing(@RequestBody(required = false) TypingRequest request) {
        messageService.typing(request == null ? null : request.clientId(),
                request == null || request.typing() == null || request.typing());
        return ResponseEntity.noContent().build();
    }
}
