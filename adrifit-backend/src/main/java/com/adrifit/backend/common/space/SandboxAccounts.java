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
        assignExistingLibraryOnce();
    }

    /**
     * Routines, diets and general tasks created before the test space existed were made during the
     * tests (the real trainer had no account yet): they go to the test space, except the trainer's own
     * templates that ship with the app. Done only once (app_settings flag).
     */
    private void assignExistingLibraryOnce() {
        boolean testAccounts = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT COUNT(*) > 0 FROM users WHERE sandbox = TRUE AND role = 'TRAINER'", Boolean.class));
        boolean done = Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT COUNT(*) > 0 FROM app_settings WHERE setting_key = ?", Boolean.class, LIBRARY_DONE));
        if (!testAccounts || done) {
            return;
        }
        int w = jdbc.update("UPDATE workouts SET sandbox = TRUE WHERE sandbox = FALSE AND name <> ?", ADRI_WORKOUT);
        int d = jdbc.update("UPDATE diets SET sandbox = TRUE WHERE sandbox = FALSE AND name <> ?", ADRI_DIET);
        int t = jdbc.update("UPDATE trainer_tasks SET sandbox = TRUE WHERE sandbox = FALSE AND client_id IS NULL");
        jdbc.update("INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)",
                LIBRARY_DONE, "true");
        log.info("Test space: existing library moved to the test space ({} routines, {} diets, {} general tasks); "
                + "the trainer's templates that ship with the app stay his", w, d, t);
    }

    private static final String LIBRARY_DONE = "sandbox.library-assigned";
    /** Templates from the trainer's PDFs (migration V8): they are his, not test data. */
    private static final String ADRI_WORKOUT = "Hipertrofia 5 días · Adri";
    private static final String ADRI_DIET = "Dieta ON/OFF · 15.000 y 13.000 pasos";
}
