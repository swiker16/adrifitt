package com.adrifit.backend.auth.service;

import com.adrifit.backend.auth.dto.AuthResponse;
import com.adrifit.backend.auth.dto.ChangePasswordRequest;
import com.adrifit.backend.auth.dto.LoginRequest;
import com.adrifit.backend.auth.dto.MeResponse;
import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.JwtService;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import com.adrifit.backend.user.service.UserService;
import java.util.Map;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final JwtService jwtService;
    private final UserRepository userRepository;
    private final UserService userService;
    private final ClientRepository clientRepository;
    private final PasswordEncoder passwordEncoder;
    private final com.adrifit.backend.passkey.repository.PasskeyCredentialRepository passkeyRepository;
    private final LoginAttempts attempts;
    private final com.adrifit.backend.privacy.PrivacyService privacy;

    public AuthService(AuthenticationManager authenticationManager,
                       JwtService jwtService,
                       UserRepository userRepository,
                       UserService userService,
                       ClientRepository clientRepository,
                       PasswordEncoder passwordEncoder,
                       com.adrifit.backend.passkey.repository.PasskeyCredentialRepository passkeyRepository,
                       LoginAttempts attempts,
                       com.adrifit.backend.privacy.PrivacyService privacy) {
        this.privacy = privacy;
        this.attempts = attempts;
        this.passkeyRepository = passkeyRepository;
        this.authenticationManager = authenticationManager;
        this.jwtService = jwtService;
        this.userRepository = userRepository;
        this.userService = userService;
        this.clientRepository = clientRepository;
        this.passwordEncoder = passwordEncoder;
    }

    /** @param ip client address, for the attempt limits (see LoginAttempts) */
    public AuthResponse login(LoginRequest request, String ip) {
        String username = request.username().trim();
        // Counted before the password is checked, so parallel requests can't all get past the limit.
        LoginAttempts.Attempt attempt = attempts.start(username, userRepository.existsByUsernameIgnoreCase(username), ip);
        try {
            authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(username, request.password()));
        } catch (AuthenticationException e) {
            attempts.failed(attempt);
            throw e;
        }
        attempts.succeeded(attempt);

        User user = userRepository.findByUsername(username)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado"));
        return issueToken(user);
    }

    /** JWT session for an already authenticated user (password or passkey). */
    public AuthResponse issueToken(User user) {
        // "tv": the session ends when the password changes (JwtAuthenticationFilter compares it).
        String token = jwtService.generateToken(
                user.getUsername(),
                Map.of("role", user.getRole().name(), "userId", user.getId(),
                        JwtService.TOKEN_VERSION_CLAIM, user.getTokenVersion()));
        return new AuthResponse(token, user.getId(), user.getUsername(), user.getRole(), user.isMustChangePassword(), user.isSandbox());
    }

    @Transactional(readOnly = true)
    public MeResponse me() {
        User user = userService.getCurrentUser();
        Client client = clientRepository.findByUserId(user.getId()).orElse(null);
        return new MeResponse(user.getId(), user.getUsername(), user.getEmail(), user.getRole(),
                user.isMustChangePassword(),
                client != null ? client.getId() : null,
                client != null ? client.getFirstName() : null,
                client != null ? client.getLastName() : null,
                passkeyRepository.countByUserId(user.getId()),
                privacy.hasAccepted(user),
                user.getDeletionRequestedAt());
    }

    /**
     * Ends every session of the user (other devices included) and returns a new one for this device.
     */
    @Transactional
    public AuthResponse changePassword(ChangePasswordRequest request, String ip) {
        User user = userService.getCurrentUser();
        confirmPassword(user, request.currentPassword(), ip, "La contraseña actual no es correcta");
        if (request.currentPassword().equals(request.newPassword())) {
            throw new BusinessException("La nueva contraseña debe ser distinta de la actual");
        }
        user.changePassword(passwordEncoder.encode(request.newPassword()));
        user.setMustChangePassword(false);
        userRepository.save(user);
        return issueToken(user);
    }

    /**
     * The signed-in user types their password again before a sensitive change (new password, new
     * passkey). Wrong answers count like failed logins, so a stolen session can't be used to guess it.
     */
    public void confirmPassword(User user, String rawPassword, String ip, String wrongMessage) {
        LoginAttempts.Attempt attempt = attempts.start(user.getUsername(), true, ip);
        if (rawPassword == null || !passwordEncoder.matches(rawPassword, user.getPassword())) {
            attempts.failed(attempt);
            throw new BusinessException(wrongMessage);
        }
        attempts.succeeded(attempt);
    }
}
