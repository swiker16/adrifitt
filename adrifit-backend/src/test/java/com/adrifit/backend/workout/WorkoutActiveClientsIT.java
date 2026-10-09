package com.adrifit.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** GET /api/workouts/{id}/clients: who has the routine active right now (trainer's routine detail). */
class WorkoutActiveClientsIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void listsOnlyTheClientsWithTheRoutineActive_newestFirst() {
        Long torso = workout("Torso / Pierna", trainer);
        Long fullBody = workout("Full body", trainer);
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        Long david = client("david", "David", "Sanz");
        Long ana = client("ana", "Ana", "López");

        assign(carlos, torso);
        assign(david, torso);
        assign(laura, torso);
        assign(ana, fullBody);
        // David moves on to another routine: no longer "using" this one.
        assign(david, fullBody);
        // Fix the dates so the order does not depend on the clock resolution.
        jdbc.update("UPDATE client_workouts SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse("2026-09-22T10:00:00Z")), carlos);
        jdbc.update("UPDATE client_workouts SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse("2026-10-09T08:30:00Z")), laura);

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/workouts/" + torso + "/clients", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> rows = response.getBody();
        assertThat(rows).extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura, carlos);
        assertThat(rows.get(0)).containsEntry("firstName", "Laura").containsEntry("lastName", "Martín");
        assertThat(Instant.parse((String) rows.get(0).get("assignedAt"))).isEqualTo(Instant.parse("2026-10-09T08:30:00Z"));
        assertThat(rows.get(1)).containsEntry("firstName", "Carlos").containsEntry("lastName", "Ruiz");
        assertThat(Instant.parse((String) rows.get(1).get("assignedAt"))).isEqualTo(Instant.parse("2026-09-22T10:00:00Z"));
        assertThat(rows.get(0)).containsOnlyKeys("clientId", "firstName", "lastName", "assignedAt");

        assertThat(getList("/api/workouts/" + fullBody + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactlyInAnyOrder(ana, david);
    }

    @Test
    void routineWithoutActiveClients_givesAnEmptyList() {
        Long torso = workout("Torso / Pierna", trainer);
        Long other = workout("Otra", trainer);
        Long laura = client("laura", "Laura", "Martín");
        assign(laura, torso);
        assign(laura, other);

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/workouts/" + torso + "/clients", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).isEmpty();
    }

    @Test
    void unknownRoutine_isNotFound_andClientsCannotAskForIt() {
        Long torso = workout("Torso / Pierna", trainer);
        Long laura = client("laura", "Laura", "Martín");
        assign(laura, torso);

        assertThat(get("/api/workouts/999999/clients", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        String lauraToken = login("laura", "secret123");
        assertThat(get("/api/workouts/" + torso + "/clients", lauraToken).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/workouts/" + torso + "/clients", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void testSpace_eachTrainerOnlySeesHisRoutinesAndClients() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long realRoutine = workout("Real", trainer);
        Long testRoutine = workout("Prueba", test);
        Long laura = client("laura", "Laura", "Martín");
        Long prueba = createClient(test, "prueba", "prueba@mail.com", "secret123");
        assign(laura, realRoutine);
        assertThat(post("/api/workouts/clients/" + prueba + "/assign", Map.of("workoutId", testRoutine), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);

        assertThat(get("/api/workouts/" + realRoutine + "/clients", test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/workouts/" + testRoutine + "/clients", trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(getList("/api/workouts/" + testRoutine + "/clients", test).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(prueba);
        assertThat(getList("/api/workouts/" + realRoutine + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);

        // An old assignment that crossed spaces (before the space checks) is never listed.
        jdbc.update("INSERT INTO client_workouts (client_id, workout_id, assigned_at, active) VALUES (?, ?, CURRENT_TIMESTAMP, TRUE)",
                prueba, realRoutine);
        assertThat(getList("/api/workouts/" + realRoutine + "/clients", trainer).getBody())
                .extracting(r -> ((Number) r.get("clientId")).longValue()).containsExactly(laura);
    }

    private Long client(String username, String firstName, String lastName) {
        Long id = createClient(trainer, username, username + "@mail.com", "secret123");
        jdbc.update("UPDATE clients SET first_name = ?, last_name = ? WHERE id = ?", firstName, lastName, id);
        return id;
    }

    private void assign(Long clientId, Long workoutId) {
        assertThat(post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
    }

    private Long workout(String name, String token) {
        Map<String, Object> exercise = Map.of("exerciseName", "Press banca", "orderIndex", 0, "dayNumber", 1, "dayName", "Torso",
                "muscleGroup", "Pecho", "blocks", List.of(Map.of("type", "NORMAL", "sets", 3, "reps", "10")));
        ResponseEntity<Map<String, Object>> created = post("/api/workouts",
                Map.of("name", name, "daysPerWeek", 1, "exercises", List.of(exercise)), token);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        return id(created);
    }
}
