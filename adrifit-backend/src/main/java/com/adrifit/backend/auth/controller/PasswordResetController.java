package com.adrifit.backend.auth.controller;

import com.adrifit.backend.auth.dto.AuthResponse;
import com.adrifit.backend.auth.service.PasswordResetService;
import com.adrifit.backend.auth.service.PasswordResetService.ResetInfo;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** "¿Has olvidado tu contraseña?" (public). */
@RestController
@RequestMapping("/api/public/password-reset")
public class PasswordResetController {

    public record ForgotRequest(@NotBlank(message = "Escribe tu email o tu usuario") @Size(max = 255) String emailOrUsername) {
    }

    public record ResetRequest(@NotBlank(message = "Escribe tu nueva contraseña")
                               @Size(min = 8, max = 100, message = "La contraseña debe tener entre 8 y 100 caracteres") String password) {
    }

    private final PasswordResetService service;

    public PasswordResetController(PasswordResetService service) {
        this.service = service;
    }

    /**
     * Always 202: the answer doesn't say whether the account exists. Limited per IP: the connection's,
     * or the one the reverse proxy reports (server.forward-headers-strategy), never a header as sent.
     */
    @PostMapping
    public ResponseEntity<Void> request(@Valid @RequestBody ForgotRequest request, HttpServletRequest http) {
        service.request(request.emailOrUsername(), http.getRemoteAddr());
        return ResponseEntity.accepted().build();
    }

    @GetMapping("/{token}")
    public ResponseEntity<ResetInfo> info(@PathVariable String token) {
        return ResponseEntity.ok(service.info(token));
    }

    @PostMapping("/{token}")
    public ResponseEntity<AuthResponse> reset(@PathVariable String token, @Valid @RequestBody ResetRequest request) {
        return ResponseEntity.ok(service.reset(token, request.password()));
    }
}
