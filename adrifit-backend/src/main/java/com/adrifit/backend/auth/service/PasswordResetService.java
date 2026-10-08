package com.adrifit.backend.auth.service;

import com.adrifit.backend.auth.dto.AuthResponse;
import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.repository.ClientRepository;
import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecureTokens;
import com.adrifit.backend.email.domain.EmailType;
import com.adrifit.backend.email.service.EmailService;
import com.adrifit.backend.email.service.EmailTemplates;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * "¿Has olvidado tu contraseña?" for clients and the trainer: an e-mail with a single-use link that
 * expires in one hour. The answer never reveals whether an account exists.
 */
@Service
public class PasswordResetService {

    private static final Logger log = LoggerFactory.getLogger(PasswordResetService.class);
    public static final Duration VALIDITY = Duration.ofHours(1);
    private static final int MAX_PER_IP_PER_HOUR = 10;
    private static final int MAX_PER_ACCOUNT_PER_HOUR = 3;

    public record ResetInfo(String firstName, String username) {
    }

    private final UserRepository users;
    private final ClientRepository clients;
    private final PasswordEncoder passwordEncoder;
    private final AuthService authService;
    private final EmailService emailService;
    private final EmailTemplates templates;
    private final Map<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();
    private final Clock clock;

    public PasswordResetService(UserRepository users, ClientRepository clients, PasswordEncoder passwordEncoder,
                                AuthService authService, EmailService emailService, EmailTemplates templates,
                                Clock clock) {
        this.clock = clock;
        this.users = users;
        this.clients = clients;
        this.passwordEncoder = passwordEncoder;
        this.authService = authService;
        this.emailService = emailService;
        this.templates = templates;
    }

    /** E-mail or username. Sends the link when the account exists; says nothing otherwise. */
    @Transactional
    public void request(String emailOrUsername, String ip) {
        if (!allowed("ip:" + ip, MAX_PER_IP_PER_HOUR)) {
            throw new BusinessException("Demasiados intentos seguidos. Espera un rato y vuelve a intentarlo.");
        }
        String id = emailOrUsername == null ? "" : emailOrUsername.trim();
        if (id.isEmpty()) {
            throw new BusinessException("Escribe tu email o tu usuario.");
        }
        Optional<User> found = id.contains("@") ? users.findByEmailIgnoreCase(id) : users.findByUsername(id);
        if (found.isEmpty() || !allowed("user:" + found.get().getId(), MAX_PER_ACCOUNT_PER_HOUR)) {
            return;
        }
        User user = found.get();
        String token = SecureTokens.generate();
        user.setResetTokenHash(SecureTokens.hash(token));
        user.setResetExpiresAt(Instant.now(clock).plus(VALIDITY));
        users.save(user);
        Optional<Client> client = clients.findByUserId(user.getId());
        String firstName = client.map(Client::getFirstName).orElse(user.getUsername());
        emailService.queue(client.map(Client::getId).orElse(null), user.getEmail(), firstName, EmailType.PASSWORD_RESET,
                "Restablece tu contraseña de AdriFitt",
                templates.passwordResetLink(firstName, user.getUsername(), templates.link("/restablecer/" + token)));
        log.info("Password reset link sent to user {}", user.getId());
    }

    @Transactional(readOnly = true)
    public ResetInfo info(String token) {
        User user = valid(token);
        String firstName = clients.findByUserId(user.getId()).map(Client::getFirstName).orElse(user.getUsername());
        return new ResetInfo(firstName, user.getUsername());
    }

    /** Sets the new password, uses up the link and signs the user in. */
    @Transactional
    public AuthResponse reset(String token, String password) {
        User user = valid(token);
        if (password == null || password.length() < 8) {
            throw new BusinessException("La contraseña debe tener al menos 8 caracteres");
        }
        user.setPassword(passwordEncoder.encode(password));
        user.setMustChangePassword(false);
        user.setResetTokenHash(null);
        user.setResetExpiresAt(null);
        // A client who never activated the account has just chosen a password: it's active now.
        user.setActivationTokenHash(null);
        user.setActivationExpiresAt(null);
        users.save(user);
        return authService.issueToken(user);
    }

    private User valid(String token) {
        if (token == null || token.isBlank()) {
            throw new ResourceNotFoundException("Este enlace no es válido");
        }
        User user = users.findByResetTokenHash(SecureTokens.hash(token))
                .orElseThrow(() -> new ResourceNotFoundException("Este enlace no es válido o ya se ha usado. Pide uno nuevo."));
        if (user.getResetExpiresAt() == null || user.getResetExpiresAt().isBefore(Instant.now(clock))) {
            throw new BusinessException("Este enlace ha caducado (dura 1 hora). Pide uno nuevo desde «¿Has olvidado tu contraseña?».");
        }
        return user;
    }

    private boolean allowed(String key, int max) {
        Instant now = Instant.now(clock);
        Deque<Instant> times = attempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (times) {
            while (!times.isEmpty() && times.peekFirst().isBefore(now.minus(Duration.ofHours(1)))) {
                times.pollFirst();
            }
            if (times.size() >= max) {
                return false;
            }
            times.addLast(now);
            return true;
        }
    }
}
