package db.migration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/**
 * V40 on a database that already has routines: they keep everything, get no level or duration and count
 * as last edited when they were created. The IT can't see this: H2 starts empty there.
 */
class V40WorkoutLibraryFieldsTest {

    // Own in-memory database, so it never touches the one the Spring tests share.
    private final DriverManagerDataSource dataSource = new DriverManagerDataSource(
            "jdbc:h2:mem:v40-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;"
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

    @Test
    void existingRoutines_countAsEditedWhenCreated_withoutLevelOrDuration() {
        migrateTo("26");
        OffsetDateTime created = OffsetDateTime.parse("2025-11-03T18:20:00Z");
        jdbc.update("INSERT INTO workouts (name, objective, days_per_week, created_at, sandbox) VALUES ('Torso / Pierna', 'Hipertrofia', 4, ?, FALSE)",
                created);
        long before = jdbc.queryForObject("SELECT COUNT(*) FROM workouts", Long.class);

        migrateTo("40");

        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM workouts", Long.class)).isEqualTo(before);
        Map<String, Object> row = jdbc.queryForMap("SELECT * FROM workouts WHERE name = 'Torso / Pierna'");
        assertThat(row.get("level")).isNull();
        assertThat(row.get("duration_weeks")).isNull();
        assertThat(row.get("objective")).isEqualTo("Hipertrofia");
        assertThat(jdbc.queryForObject("SELECT updated_at FROM workouts WHERE name = 'Torso / Pierna'", OffsetDateTime.class)
                .toInstant()).isEqualTo(created.toInstant());
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM workouts WHERE updated_at <> created_at", Long.class)).isZero();

        // A routine written without the new columns still gets a date; a level outside the list is refused.
        jdbc.update("INSERT INTO workouts (name, created_at, sandbox) VALUES ('Nueva', CURRENT_TIMESTAMP, FALSE)");
        assertThat(jdbc.queryForObject("SELECT updated_at FROM workouts WHERE name = 'Nueva'", OffsetDateTime.class)).isNotNull();
        jdbc.update("UPDATE workouts SET level = 'ADVANCED', duration_weeks = 12 WHERE name = 'Nueva'");
        assertThatThrownBy(() -> jdbc.update("UPDATE workouts SET level = 'EXPERT' WHERE name = 'Nueva'"))
                .isInstanceOf(DataIntegrityViolationException.class);
    }
}
