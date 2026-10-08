package com.adrifit.backend.auth.controller;

import com.adrifit.backend.auth.dto.AuthResponse;
import com.adrifit.backend.auth.dto.ChangePasswordRequest;
import com.adrifit.backend.auth.dto.LoginRequest;
import com.adrifit.backend.auth.dto.MeResponse;
import com.adrifit.backend.auth.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    /**
     * Limited attempts per username and per IP (429 when exceeded). The IP is the connection's, or
     * the one the reverse proxy reports (server.forward-headers-strategy), never a header as sent.
     */
    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request, HttpServletRequest http) {
        return ResponseEntity.ok(authService.login(request, http.getRemoteAddr()));
    }

    @GetMapping("/me")
    public ResponseEntity<MeResponse> me() {
        return ResponseEntity.ok(authService.me());
    }

    /** The other sessions end; the answer is the new session of this device. */
    @PostMapping("/change-password")
    public ResponseEntity<AuthResponse> changePassword(@Valid @RequestBody ChangePasswordRequest request,
                                                       HttpServletRequest http) {
        return ResponseEntity.ok(authService.changePassword(request, http.getRemoteAddr()));
    }
}
