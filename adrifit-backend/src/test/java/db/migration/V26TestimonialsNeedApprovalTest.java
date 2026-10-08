package db.migration;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V26 on a database that already has reviews: they were published at once, so they count as decided
 * (reviewed_at = created_at) and keep their visibility; only new ones start hidden. The IT can't see
 * this: H2 starts empty there and no review exists when V26 runs.
 */
class V26TestimonialsNeedApprovalTest {

    // Own in-memory database, so it never touches the one the Spring tests share.
    private final DriverManagerDataSource dataSource = new DriverManagerDataSource(
            "jdbc:h2:mem:v26-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;"
                    + "DEFAULT_NULL_ORDERING=HIGH", "sa", "");
    private final JdbcTemplate jdbc = new JdbcTemplate(dataSource);

    @AfterEach
    void dropDatabase() {
        jdbc.execute("SHUTDOWN");
    }

    private void migrateTo(String version) {
        Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/migration")
                // Empty food catalog: V17 has nothing to do with this.
                .placeholders(Map.of("foodsCsv", "none"))
                .target(version)
                .load()
                .migrate();
    }

    private long client(String username) {
        jdbc.update("INSERT INTO users (username, email, password, role) VALUES (?, ?, 'x', 'CLIENT')",
                username, username + "@mail.com");
        Long userId = jdbc.queryForObject("SELECT id FROM users WHERE username = ?", Long.class, username);
        jdbc.update("INSERT INTO clients (user_id, first_name, last_name, created_at) VALUES (?, ?, 'T', CURRENT_TIMESTAMP)",
                userId, username);
        return jdbc.queryForObject("SELECT id FROM clients WHERE user_id = ?", Long.class, userId);
    }

    @Test
    void existingReviews_areDecidedAndKeepTheirVisibility_newOnesStartHidden() {
        migrateTo("24");
        OffsetDateTime published = OffsetDateTime.parse("2025-03-14T10:15:30Z");
        OffsetDateTime hiddenLater = OffsetDateTime.parse("2025-06-01T08:00:00Z");
        long ana = client("ana");
        long luis = client("luis");
        jdbc.update("INSERT INTO testimonials (client_id, author_name, rating, content, created_at) VALUES (?, 'Ana T.', 5, 'En la landing', ?)",
                ana, published);
        // Hidden by the trainer before V26.
        jdbc.update("INSERT INTO testimonials (client_id, author_name, rating, content, visible, created_at) "
                + "VALUES (?, 'Luis T.', 4, 'Oculta', FALSE, ?)", luis, hiddenLater);
        assertThat(jdbc.queryForObject("SELECT visible FROM testimonials WHERE client_id = ?", Boolean.class, ana)).isTrue();

        migrateTo("26");

        assertThat(jdbc.queryForObject("SELECT visible FROM testimonials WHERE client_id = ?", Boolean.class, ana)).isTrue();
        assertThat(jdbc.queryForObject("SELECT reviewed_at FROM testimonials WHERE client_id = ?", OffsetDateTime.class, ana)
                .toInstant()).isEqualTo(published.toInstant());
        assertThat(jdbc.queryForObject("SELECT visible FROM testimonials WHERE client_id = ?", Boolean.class, luis)).isFalse();
        assertThat(jdbc.queryForObject("SELECT reviewed_at FROM testimonials WHERE client_id = ?", OffsetDateTime.class, luis)
                .toInstant()).isEqualTo(hiddenLater.toInstant());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM testimonials WHERE reviewed_at IS NULL", Long.class)).isZero();

        // A review written after V26 without saying otherwise is hidden and pending.
        long eva = client("eva");
        jdbc.update("INSERT INTO testimonials (client_id, author_name, rating, content, created_at) "
                + "VALUES (?, 'Eva T.', 5, 'Nueva', CURRENT_TIMESTAMP)", eva);
        assertThat(jdbc.queryForObject("SELECT visible FROM testimonials WHERE client_id = ?", Boolean.class, eva)).isFalse();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM testimonials WHERE client_id = ? AND reviewed_at IS NULL",
                Long.class, eva)).isEqualTo(1);
    }
}
