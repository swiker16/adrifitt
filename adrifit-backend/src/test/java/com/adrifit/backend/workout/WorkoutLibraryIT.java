package com.adrifit.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Trainer's routine library: level and duration of each routine, the date of its last save and who has
 * it active (GET /api/workouts: the first 3 clients and how many), plus "Duplicar plantilla".
 */
class WorkoutLibraryIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    // ── level, duration and last save ──────────────────────────────────────

    @Test
    void levelAndDuration_areSaved_changed_copied_andOptional() {
        ResponseEntity<Map<String, Object>> created = post("/api/workouts", routine("Fuerza 5×5", "INTERMEDIATE", 8, "Press banca"), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("level", "INTERMEDIATE").containsEntry("durationWeeks", 8);
        assertThat(created.getBody().get("updatedAt")).isNotNull();
        Long id = id(created);

        ResponseEntity<Map<String, Object>> updated = put("/api/workouts/" + id, routine("Fuerza 5×5", "ADVANCED", 12, "Press banca"), trainer);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(updated.getBody()).containsEntry("level", "ADVANCED").containsEntry("durationWeeks", 12);

        ResponseEntity<Map<String, Object>> copy = post("/api/workouts/" + id + "/duplicate", Map.of(), trainer);
        assertThat(copy.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(copy.getBody()).containsEntry("name", "Fuerza 5×5 (copia)")
                .containsEntry("level", "ADVANCED").containsEntry("durationWeeks", 12);
        assertThat(id(copy)).isNotEqualTo(id);

        // Both optional: a save without them leaves the routine without level or duration.
        ResponseEntity<Map<String, Object>> cleared = put("/api/workouts/" + id, routine("Fuerza 5×5", null, null, "Press banca"), trainer);
        assertThat(cleared.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(cleared.getBody().get("level")).isNull();
        assertThat(cleared.getBody().get("durationWeeks")).isNull();
        assertThat(get("/api/workouts/" + id, trainer).getBody().get("level")).isNull();
    }

    @Test
    void unknownLevel_orDurationOutOfRange_isRejected() {
        ResponseEntity<Map<String, Object>> level = post("/api/workouts", routine("Rutina", "EXPERT", 8, "Sentadilla"), trainer);
        assertThat(level.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat((String) level.getBody().get("message")).isEqualTo("El nivel debe ser Principiante, Intermedio o Avanzado");

        for (int weeks : new int[] {0, 53}) {
            ResponseEntity<Map<String, Object>> duration = post("/api/workouts", routine("Rutina", "BEGINNER", weeks, "Sentadilla"), trainer);
            assertThat(duration.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat((String) duration.getBody().get("message")).isEqualTo("La duración debe ser de 1 a 52 semanas");
        }
        assertThat(count("SELECT COUNT(*) FROM workouts")).isZero();
    }

    @Test
    void lastSave_movesOnEverySave_alsoWhenOnlyTheExercisesChange() {
        Long id = id(post("/api/workouts", routine("Torso / Pierna", "BEGINNER", 6, "Press banca"), trainer));
        Instant old = Instant.parse("2026-01-05T09:00:00Z");
        jdbc.update("UPDATE workouts SET updated_at = ?, created_at = ? WHERE id = ?",
                java.sql.Timestamp.from(old), java.sql.Timestamp.from(old), id);
        Instant before = Instant.now().minusSeconds(5);

        // Same name, level, duration… only another exercise.
        ResponseEntity<Map<String, Object>> saved = put("/api/workouts/" + id, routine("Torso / Pierna", "BEGINNER", 6, "Remo con barra"), trainer);

        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        Instant updatedAt = Instant.parse((String) get("/api/workouts/" + id, trainer).getBody().get("updatedAt"));
        assertThat(updatedAt).isAfter(before);
        assertThat(Instant.parse((String) get("/api/workouts/" + id, trainer).getBody().get("createdAt"))).isEqualTo(old);
    }

    // ── who has each routine (GET /api/workouts) ───────────────────────────

    @Test
    void library_saysHowManyClientsHaveEachRoutine_andTheFirstThree_newestFirst() {
        Long torso = id(post("/api/workouts", routine("Torso / Pierna", "INTERMEDIATE", 8, "Press banca"), trainer));
        Long fuerza = id(post("/api/workouts", routine("Fuerza 5×5", "ADVANCED", 12, "Sentadilla"), trainer));
        Long casa = id(post("/api/workouts", routine("Casa con mancuernas", null, null, "Zancadas"), trainer));
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        Long ana = client("ana", "ángela", "pérez");
        Long david = client("david", "David", "Sanz");
        Long eva = client("eva", "Eva", "");
        assign(laura, torso);
        assign(carlos, torso);
        assign(ana, torso);
        assign(david, torso);
        assign(eva, fuerza);
        // Eva first had "Casa": an old assignment no longer counts.
        jdbc.update("INSERT INTO client_workouts (client_id, workout_id, assigned_at, end_date, active) "
                + "VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_DATE, FALSE)", eva, casa);
        at(laura, "2026-10-01T10:00:00Z");
        at(carlos, "2026-10-08T10:00:00Z");
        at(ana, "2026-10-09T08:00:00Z");
        at(david, "2026-09-20T10:00:00Z");

        ResponseEntity<List<Map<String, Object>>> response = getList("/api/workouts", trainer);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> torsoCard = byId(response.getBody(), torso);
        assertThat(torsoCard).containsEntry("assignedCount", 4).containsEntry("level", "INTERMEDIATE").containsEntry("durationWeeks", 8);
        assertThat(clients(torsoCard)).containsExactly(
                Map.of("clientId", ana.intValue(), "initials", "ÁP"),
                Map.of("clientId", carlos.intValue(), "initials", "CR"),
                Map.of("clientId", laura.intValue(), "initials", "LM"));
        assertThat(clients(byId(response.getBody(), fuerza))).containsExactly(Map.of("clientId", eva.intValue(), "initials", "E"));
        assertThat(byId(response.getBody(), fuerza)).containsEntry("assignedCount", 1);
        assertThat(byId(response.getBody(), casa)).containsEntry("assignedCount", 0);
        assertThat(clients(byId(response.getBody(), casa))).isEmpty();
        // The library still brings the exercises (the editor and other screens use them).
        assertThat((List<?>) torsoCard.get("exercises")).hasSize(1);
    }

    @Test
    void clientResponses_neverCarryOtherClientsInitials() {
        Long torso = id(post("/api/workouts", routine("Torso / Pierna", "INTERMEDIATE", 8, "Press banca"), trainer));
        Long laura = client("laura", "Laura", "Martín");
        Long carlos = client("carlos", "Carlos", "Ruiz");
        assign(laura, torso);
        assign(carlos, torso);
        String lauraToken = login("laura", "secret123");

        Map<String, Object> mine = get("/api/workouts/me", lauraToken).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> workout = (Map<String, Object>) mine.get("workout");
        assertThat(workout).containsEntry("level", "INTERMEDIATE").doesNotContainKeys("assignedClients", "assignedCount");
        assertThat(get("/api/workouts/" + torso, lauraToken).getBody()).doesNotContainKeys("assignedClients", "assignedCount");
        // The trainer's detail does not need them either (the library is the only one).
        assertThat(get("/api/workouts/" + torso, trainer).getBody()).doesNotContainKeys("assignedClients", "assignedCount");
        assertThat(get("/api/workouts", lauraToken).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void testSpace_eachTrainerCountsOnlyHisRoutinesAndClients() {
        String test = testTrainer();
        Long real = id(post("/api/workouts", routine("Real", "BEGINNER", 4, "Press banca"), trainer));
        Long prueba = id(post("/api/workouts", routine("Prueba", "BEGINNER", 4, "Press banca"), test));
        Long laura = client("laura", "Laura", "Martín");
        Long testClient = createClient(test, "prueba", "prueba@mail.com", "secret123");
        assign(laura, real);
        assertThat(post("/api/workouts/clients/" + testClient + "/assign", Map.of("workoutId", prueba), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        // An old assignment that crossed spaces (before the space checks) is never counted.
        jdbc.update("INSERT INTO client_workouts (client_id, workout_id, assigned_at, active) VALUES (?, ?, CURRENT_TIMESTAMP, TRUE)",
                testClient, real);

        List<Map<String, Object>> realLibrary = getList("/api/workouts", trainer).getBody();
        assertThat(realLibrary).extracting(w -> ((Number) w.get("id")).longValue()).containsExactly(real);
        assertThat(realLibrary.get(0)).containsEntry("assignedCount", 1);
        assertThat(clients(realLibrary.get(0))).extracting(c -> ((Number) c.get("clientId")).longValue()).containsExactly(laura);

        List<Map<String, Object>> testLibrary = getList("/api/workouts", test).getBody();
        assertThat(testLibrary).extracting(w -> ((Number) w.get("id")).longValue()).containsExactly(prueba);
        assertThat(testLibrary.get(0)).containsEntry("assignedCount", 1);
        assertThat(clients(testLibrary.get(0))).extracting(c -> ((Number) c.get("clientId")).longValue()).containsExactly(testClient);

        // Duplicating a routine of the other space: as if it did not exist.
        assertThat(post("/api/workouts/" + real + "/duplicate", Map.of(), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/workouts/" + prueba + "/duplicate", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        Long testCopy = id(post("/api/workouts/" + prueba + "/duplicate", Map.of(), test));
        assertThat(getList("/api/workouts", test).getBody()).extracting(w -> ((Number) w.get("id")).longValue())
                .containsExactlyInAnyOrder(prueba, testCopy);
        assertThat(getList("/api/workouts", trainer).getBody()).extracting(w -> ((Number) w.get("id")).longValue())
                .containsExactly(real);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    private static Map<String, Object> routine(String name, String level, Integer weeks, String exercise) {
        Map<String, Object> ex = Map.of("exerciseName", exercise, "orderIndex", 0, "dayNumber", 1, "dayName", "Día A",
                "muscleGroup", "Pecho", "blocks", List.of(Map.of("type", "NORMAL", "sets", 3, "reps", "10")));
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("objective", "Hipertrofia");
        body.put("daysPerWeek", 1);
        if (level != null) body.put("level", level);
        if (weeks != null) body.put("durationWeeks", weeks);
        body.put("exercises", List.of(ex));
        return body;
    }

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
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

    /** Fixes the date of the client's active assignment, so the order does not depend on the clock resolution. */
    private void at(Long clientId, String instant) {
        jdbc.update("UPDATE client_workouts SET assigned_at = ? WHERE client_id = ? AND active = TRUE",
                java.sql.Timestamp.from(Instant.parse(instant)), clientId);
    }

    private static Map<String, Object> byId(List<Map<String, Object>> rows, Long id) {
        return rows.stream().filter(r -> ((Number) r.get("id")).longValue() == id).findFirst()
                .orElseThrow(() -> new AssertionError("Routine " + id + " not listed"));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> clients(Map<String, Object> card) {
        return (List<Map<String, Object>>) card.get("assignedClients");
    }
}
