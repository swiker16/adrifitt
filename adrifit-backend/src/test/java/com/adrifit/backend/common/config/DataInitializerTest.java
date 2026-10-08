package com.adrifit.backend.common.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.adrifit.backend.plan.repository.PlanRepository;
import com.adrifit.backend.user.domain.Role;
import com.adrifit.backend.user.domain.User;
import com.adrifit.backend.user.repository.UserRepository;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

/** The trainer account created on the first start only has a first password: it must be changed. */
class DataInitializerTest {

    private final UserRepository users = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final PlanRepository plans = mock(PlanRepository.class);

    @Test
    void trainerCreatedFromTrainerPassword_mustChangeIt() {
        User created = run("una-clave-del-entorno");
        assertThat(created.getRole()).isEqualTo(Role.TRAINER);
        assertThat(created.getUsername()).isEqualTo("adrifitt");
        assertThat(created.isMustChangePassword()).isTrue();
        verify(encoder).encode("una-clave-del-entorno");
    }

    @Test
    void trainerCreatedWithARandomPassword_mustChangeItToo() {
        assertThat(run("").isMustChangePassword()).isTrue();
        assertThat(run(null).isMustChangePassword()).isTrue();
    }

    @Test
    void anExistingTrainerIsLeftAsItIs() {
        when(users.existsByUsername("adrifitt")).thenReturn(true);
        when(plans.count()).thenReturn(2L);
        new DataInitializer(users, encoder, plans, "adrifitt", "adri@mail.com", "x").run();
        verify(users, never()).save(any());
    }

    @Test
    void envExampleHasNoTrainerPassword() throws Exception {
        List<String> lines = Files.readAllLines(Path.of(".env.example"), StandardCharsets.UTF_8);
        assertThat(lines).filteredOn(l -> l.startsWith("TRAINER_PASSWORD=")).containsExactly("TRAINER_PASSWORD=");
    }

    private User run(String password) {
        when(users.existsByUsername("adrifitt")).thenReturn(false);
        when(encoder.encode(anyString())).thenReturn("{hash}");
        when(plans.count()).thenReturn(2L);
        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        new DataInitializer(users, encoder, plans, "adrifitt", "adri@mail.com", password).run();
        verify(users, org.mockito.Mockito.atLeastOnce()).save(saved.capture());
        return saved.getValue();
    }
}
