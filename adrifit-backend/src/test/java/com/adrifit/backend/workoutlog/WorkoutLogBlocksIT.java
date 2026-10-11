package com.adrifit.backend.workoutlog;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Each logged set keeps the block it belonged to ("RP 1", "S 2"…), worked out by the server from the
 * routine when it is saved, so the history keeps its labels after the trainer changes the routine.
 */
class WorkoutLogBlocksIT extends AbstractIntegrationTest {

    private String trainer;
    private String client;
    private Long clientId;
    private Long workoutId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "lucia", "lucia@mail.com", "lucia12345");
        client = login("lucia", "lucia12345");
        workoutId = id(post("/api/workouts", workout(
                exercise("Press banca", 0, List.of(
                        block("WARMUP", "sets", 1, "reps", "12", "rir", 3, "restSeconds", 90),
                        block("REST_PAUSE", "sets", 2, "miniSets", List.of(5, 5, 5), "miniRestSeconds", 15, "restSeconds", 120),
                        block("NORMAL", "sets", 2, "reps", "8-10", "rir", 2, "restSeconds", 90))),
                legacyExercise("Remo", 1, 3)), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
    }

    @Test
    void savedSets_keepTheirBlock_warmUpsNotCounted() {
        ResponseEntity<Map<String, Object>> created = post("/api/workout-logs/me", logAll(LocalDate.now()), client);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);

        List<Map<String, Object>> logged = list(created.getBody(), "exercises");
        // Rest-pause 1-2 then normal 1-2: the warm-up is not a logged row.
        assertThat(labels(list(logged.get(0), "sets"))).containsExactly("REST_PAUSE 1", "REST_PAUSE 2", "NORMAL 1", "NORMAL 2");
        // An exercise saved without blocks: its derived normal block.
        assertThat(labels(list(logged.get(1), "sets"))).containsExactly("NORMAL 1", "NORMAL 2", "NORMAL 3");
        assertThat(count("SELECT COUNT(*) FROM workout_log_sets WHERE block_type = 'REST_PAUSE'")).isEqualTo(2);

        // Only the sets that were sent, each with its own block.
        Long logId = id(created);
        Long benchId = exerciseId(0);
        Map<String, Object> partial = Map.of("performedOn", LocalDate.now().toString(), "dayNumber", 1, "sets", List.of(
                set(benchId, 4, 60), set(benchId, 2, 70)));
        ResponseEntity<Map<String, Object>> updated = put("/api/workout-logs/me/" + logId, partial, client);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(labels(list(list(updated.getBody(), "exercises").get(0), "sets"))).containsExactly("NORMAL 2", "REST_PAUSE 2");
    }

    @Test
    void history_keepsTheBlocks_afterTheRoutineChanges() {
        post("/api/workout-logs/me", logAll(LocalDate.now().minusDays(3)), client);

        // The trainer turns the rest-pause into a drop set and adds a normal series.
        ResponseEntity<Map<String, Object>> changed = put("/api/workouts/" + workoutId, workout(
                exercise("Press banca", 0, List.of(
                        block("DROP_SET", "sets", 2, "reps", "10", "dropPercent", 20, "drops", 2, "restSeconds", 90),
                        block("NORMAL", "sets", 3, "reps", "8", "rir", 2, "restSeconds", 90))),
                legacyExercise("Remo", 1, 3)), trainer);
        assertThat(changed.getStatusCode()).isEqualTo(HttpStatus.OK);

        // The client's history and the trainer's view of it still say what was done.
        List<Map<String, Object>> mine = getList("/api/workout-logs/me", client).getBody();
        assertThat(labels(list(list(mine.get(0), "exercises").get(0), "sets")))
                .containsExactly("REST_PAUSE 1", "REST_PAUSE 2", "NORMAL 1", "NORMAL 2");
        List<Map<String, Object>> seen = getList("/api/clients/" + clientId + "/workout-logs", trainer).getBody();
        assertThat(labels(list(list(seen.get(0), "exercises").get(0), "sets")))
                .containsExactly("REST_PAUSE 1", "REST_PAUSE 2", "NORMAL 1", "NORMAL 2");

        // "Última vez" of the new template comes with the blocks it had then.
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        Map<String, Object> bench = list(template, "exercises").get(0);
        assertThat(bench).containsEntry("sets", 5);
        assertThat(labels(list(bench, "previous"))).containsExactly("REST_PAUSE 1", "REST_PAUSE 2", "NORMAL 1", "NORMAL 2");

        // A new session is labelled with the new routine.
        ResponseEntity<Map<String, Object>> next = post("/api/workout-logs/me", logAll(LocalDate.now()), client);
        assertThat(next.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(labels(list(list(next.getBody(), "exercises").get(0), "sets")))
                .containsExactly("DROP_SET 1", "DROP_SET 2", "NORMAL 1", "NORMAL 2", "NORMAL 3");
    }

    @Test
    void chainedSets_logOneRowPerStretch() {
        ResponseEntity<Map<String, Object>> changed = put("/api/workouts/" + workoutId, workout(
                exercise("Press banca", 0, List.of(
                        block("CHAINED", "restSeconds", 120, "segments", List.of(
                                Map.of("reps", "10", "restSeconds", 10), Map.of("reps", "3", "restSeconds", 15), Map.of("reps", "8"))),
                        block("NORMAL", "sets", 1, "reps", "12", "restSeconds", 90))),
                legacyExercise("Remo", 1, 3)), trainer);
        assertThat(changed.getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        assertThat(list(template, "exercises").get(0)).containsEntry("sets", 4).containsEntry("targetReps", 10);
        ResponseEntity<Map<String, Object>> created = post("/api/workout-logs/me", logAll(LocalDate.now()), client);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(labels(list(list(created.getBody(), "exercises").get(0), "sets")))
                .containsExactly("CHAINED 1", "CHAINED 2", "CHAINED 3", "NORMAL 1");
    }

    @Test
    void setsLoggedBeforeTheBlocksWereStored_comeWithoutThem() {
        Long logId = id(post("/api/workout-logs/me", logAll(LocalDate.now()), client));
        // As a set saved before V30: no block columns.
        jdbc.update("UPDATE workout_log_sets SET block_type = NULL, block_index = NULL WHERE log_id = ?", logId);

        Map<String, Object> log = get("/api/workout-logs/me/" + logId, client).getBody();
        Map<String, Object> first = list(list(log, "exercises").get(0), "sets").get(0);
        assertThat(first).containsEntry("setNumber", 1).containsEntry("blockType", null).containsEntry("blockIndex", null);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private Map<String, Object> logAll(LocalDate date) {
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        List<Map<String, Object>> sets = new ArrayList<>();
        for (Map<String, Object> ex : list(template, "exercises")) {
            int n = ((Number) ex.get("sets")).intValue();
            for (int s = 1; s <= n; s++) {
                sets.add(set(((Number) ex.get("exerciseId")).longValue(), s, 50));
            }
        }
        return Map.of("performedOn", date.toString(), "dayNumber", 1, "sets", sets);
    }

    private Long exerciseId(int index) {
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        return ((Number) list(template, "exercises").get(index).get("exerciseId")).longValue();
    }

    private static Map<String, Object> set(Long exerciseId, int setNumber, double weight) {
        return Map.of("exerciseId", exerciseId, "setNumber", setNumber, "weightKg", weight, "reps", 10, "rir", 1);
    }

    private static List<String> labels(List<Map<String, Object>> sets) {
        return sets.stream().map(s -> s.get("blockType") + " " + s.get("blockIndex")).toList();
    }

    private static Map<String, Object> block(String type, Object... kv) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("type", type);
        for (int i = 0; i < kv.length; i += 2) {
            b.put((String) kv[i], kv[i + 1]);
        }
        return b;
    }

    private static Map<String, Object> exercise(String name, int order, List<Map<String, Object>> blocks) {
        Map<String, Object> e = new HashMap<>();
        e.put("exerciseName", name);
        e.put("orderIndex", order);
        e.put("dayNumber", 1);
        e.put("dayName", "Torso A");
        e.put("blocks", blocks);
        return e;
    }

    /** Saved without blocks (as before they existed): sets/reps columns only. */
    private static Map<String, Object> legacyExercise(String name, int order, int sets) {
        return Map.of("exerciseName", name, "orderIndex", order, "dayNumber", 1, "dayName", "Torso A", "sets", sets, "reps", 10);
    }

    @SafeVarargs
    private static Map<String, Object> workout(Map<String, Object>... exercises) {
        return Map.of("name", "Torso con bloques", "daysPerWeek", 1, "exercises", Arrays.asList(exercises));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
