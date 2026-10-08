package com.adrifit.backend.user.repository;

import com.adrifit.backend.user.domain.User;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByUsername(String username);

    boolean existsByUsername(String username);

    boolean existsByUsernameIgnoreCase(String username);

    boolean existsByEmail(String email);

    Optional<User> findByEmail(String email);

    java.util.List<User> findByRole(com.adrifit.backend.user.domain.Role role);

    java.util.List<User> findByRoleAndSandbox(com.adrifit.backend.user.domain.Role role, boolean sandbox);

    Optional<User> findByWebauthnUserHandle(String webauthnUserHandle);

    Optional<User> findByActivationTokenHash(String activationTokenHash);

    Optional<User> findByResetTokenHash(String resetTokenHash);

    Optional<User> findByEmailIgnoreCase(String email);
}
