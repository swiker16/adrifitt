package com.adrifit.backend.common.space;

import java.util.Arrays;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Marks the test accounts on start-up: {@code SANDBOX_USERNAMES=trainer,cliente1,cliente2} puts those
 * users in the test space, together with their clients and every client created by a test trainer.
 * Accounts are only ever added to the test space here (never taken out), so removing a name from the
 * list can't expose test data to the real trainer by surprise.
 */
@Component
@Order(20)
public class SandboxAccounts implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SandboxAccounts.class);

    private final JdbcTemplate jdbc;
    private final List<String> usernames;

    public SandboxAccounts(JdbcTemplate jdbc, @Value("${adrifit.sandbox.usernames:}") String usernames) {
        this.jdbc = jdbc;
        this.usernames = Arrays.stream(usernames.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!usernames.isEmpty()) {
            String in = String.join(",", usernames.stream().map(u -> "?").toList());
            int users = jdbc.update("UPDATE users SET sandbox = TRUE WHERE sandbox = FALSE AND username IN (" + in + ")", usernames.toArray());
            if (users > 0) {
                log.info("Test space: {} account(s) marked as test accounts ({})", users, String.join(", ", usernames));
            }
        }
        // Clients of test users, or created by a test trainer, are test clients too.
        int clients = jdbc.update("UPDATE clients SET sandbox = TRUE WHERE sandbox = FALSE AND ("
                + "user_id IN (SELECT id FROM users WHERE sandbox = TRUE) "
                + "OR trainer_id IN (SELECT id FROM users WHERE sandbox = TRUE AND role = 'TRAINER'))");
        // …and their user accounts (a client created by the test trainer).
        jdbc.update("UPDATE users SET sandbox = TRUE WHERE sandbox = FALSE AND id IN (SELECT user_id FROM clients WHERE sandbox = TRUE)");
        if (clients > 0) {
            log.info("Test space: {} client(s) moved to the test space", clients);
        }
    }
}
