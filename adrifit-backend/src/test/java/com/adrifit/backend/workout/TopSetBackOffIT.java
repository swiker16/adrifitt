package com.adrifit.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Top Set and Back Off series: storage, rules, routine texts, logging and history; old routines unchanged. */
class TopSetBackOffIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void topSetAndBackOff_roundTrip_countAsWorkSets_andAreLoggedWithTheirType() {
        ResponseEntity<Map<String, Object>> created = post("/api/workouts", workout(exercise("Sentadilla", List.of(
                block("WARMUP", "sets", 2, "reps", "5", "restSeconds", 90),
                block("TOP_SET", "sets", 1, "reps", "5", "targetWeightKg", 120.0, "rir", 1, "restSeconds", 180, "dropPercent", 50),
                block("BACK_OFF", "sets", 3, "reps", "8", "dropPercent", 15, "targetWeightKg", 100.5, "rir", 2, "restSeconds", 120,
                        "tempoUp", 3)))), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Map<String, Object> ex = list(created.getBody(), "exercises").get(0);
        List<Map<String, Object>> blocks = list(ex, "blocks");
        assertThat(blocks).extracting(b -> b.get("type")).containsExactly("WARMUP", "TOP_SET", "BACK_OFF");
        assertThat(blocks.get(1)).containsEntry("reps", "5").containsEntry("targetWeightKg", 120).containsEntry("rir", 1)
                .doesNotContainKey("dropPercent");
        assertThat(blocks.get(2)).containsEntry("targetWeightKg", 100.5).containsEntry("dropPercent", 15)
                .doesNotContainKey("tempoUp");
        // Aproximaciones don't count; 1 top set + 3 back off are the series to log.
        assertThat(ex).containsEntry("sets", 4).containsEntry("reps", 5);

        // Client: logs them and the history keeps their type and number.
        Long workoutId = id(created);
        Long clientId = createClient(trainer, "lifter", "lifter@mail.com", "secret123");
        String client = login("lifter", "secret123");
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        Map<String, Object> tex = list(template, "exercises").get(0);
        assertThat(list(tex, "blocks")).extracting(b -> b.get("type")).containsExactly("WARMUP", "TOP_SET", "BACK_OFF");
        Long exerciseId = ((Number) tex.get("exerciseId")).longValue();
        List<Map<String, Object>> sets = new ArrayList<>();
        for (int s = 1; s <= 4; s++) {
            sets.add(Map.of("exerciseId", exerciseId, "setNumber", s, "weightKg", s == 1 ? 120 : 100, "reps", s == 1 ? 5 : 8, "rir", 1));
        }
        assertThat(post("/api/workout-logs/me", Map.of("performedOn", LocalDate.now().toString(), "dayNumber", 1, "sets", sets), client)
                .getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(jdbc.queryForList("SELECT block_type || ' ' || block_index FROM workout_log_sets ORDER BY set_number", String.class))
                .containsExactly("TOP_SET 1", "BACK_OFF 1", "BACK_OFF 2", "BACK_OFF 3");
    }

    @Test
    void backOffNeedsATopSetBeforeIt_andBothNeedSetsAndReps() {
        assertBadRequest(List.of(block("BACK_OFF", "sets", 3, "reps", "8")), "exercises[0].backOffAfterTopSet",
                "Las series Back Off van después de una Top Set: añade antes la Top Set");
        assertBadRequest(List.of(block("BACK_OFF", "sets", 3, "reps", "8"), block("TOP_SET", "sets", 1, "reps", "3")),
                "exercises[0].backOffAfterTopSet", "Las series Back Off van después de una Top Set: añade antes la Top Set");
        assertBadRequest(List.of(block("TOP_SET", "sets", 1)), "exercises[0].blocks[0].reps", "Top Set: indica las repeticiones");
        assertBadRequest(List.of(block("TOP_SET", "reps", "5")), "exercises[0].blocks[0].sets", "Top Set: indica el número de series");
        assertBadRequest(List.of(block("TOP_SET", "sets", 1, "reps", "5", "targetWeightKg", 1200)),
                "exercises[0].blocks[0].targetWeightKg", "El peso objetivo va de 0 a 1000 kg");
        // Weight is optional.
        assertThat(post("/api/workouts", workout(exercise("Peso muerto", List.of(block("TOP_SET", "sets", 1, "reps", "3"),
                block("BACK_OFF", "sets", 2, "reps", "5")))), trainer).getStatusCode()).isEqualTo(HttpStatus.CREATED);
    }

    @Test
    void oldRoutinesWithoutBlocks_stillReadWithAproximacionesAndSerieLineal() {
        Map<String, Object> legacy = new HashMap<>();
        legacy.put("exerciseName", "Remo");
        legacy.put("orderIndex", 0);
        legacy.put("dayNumber", 1);
        legacy.put("sets", 3);
        legacy.put("reps", 10);
        legacy.put("rir", 2);
        legacy.put("restSeconds", 90);
        legacy.put("warmUpSets", "1 × 12");
        ResponseEntity<Map<String, Object>> created = post("/api/workouts",
                Map.of("name", "Antigua", "daysPerWeek", 1, "exercises", List.of(legacy)), trainer);
        // Saving without blocks is refused for new routines, so the old row is written as the old app did.
        if (created.getStatusCode() != HttpStatus.CREATED) {
            Long workoutId = jdbc.queryForObject("INSERT INTO workouts (name, days_per_week, created_at, updated_at, sandbox) "
                    + "VALUES ('Antigua', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, FALSE) RETURNING id", Long.class);
            jdbc.update("INSERT INTO workout_exercises (workout_id, exercise_name, sets, reps, rir, rest_seconds, order_index, day_number, warm_up_sets) "
                    + "VALUES (?, 'Remo', 3, 10, 2, 90, 0, 1, '1 × 12')", workoutId);
            created = get("/api/workouts/" + workoutId, trainer);
        }
        List<Map<String, Object>> blocks = list(list(created.getBody(), "exercises").get(0), "blocks");
        assertThat(blocks).extracting(b -> b.get("type")).containsExactly("WARMUP", "NORMAL");
        assertThat(blocks.get(1)).containsEntry("sets", 3).containsEntry("reps", "10");
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private void assertBadRequest(List<Map<String, Object>> blocks, String field, String message) {
        ResponseEntity<Map<String, Object>> r = post("/api/workouts", workout(exercise("Press", blocks)), trainer);
        assertThat(r.getStatusCode()).as(field).isEqualTo(HttpStatus.BAD_REQUEST);
        @SuppressWarnings("unchecked")
        Map<String, String> fields = (Map<String, String>) r.getBody().get("fieldErrors");
        assertThat(fields).containsEntry(field, message);
    }

    private static Map<String, Object> block(String type, Object... kv) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("type", type);
        for (int i = 0; i < kv.length; i += 2) {
            b.put((String) kv[i], kv[i + 1]);
        }
        return b;
    }

    private static Map<String, Object> exercise(String name, List<Map<String, Object>> blocks) {
        Map<String, Object> e = new HashMap<>();
        e.put("exerciseName", name);
        e.put("orderIndex", 0);
        e.put("dayNumber", 1);
        e.put("dayName", "Pierna");
        e.put("blocks", blocks);
        return e;
    }

    private static Map<String, Object> workout(Map<String, Object> exercise) {
        return Map.of("name", "Fuerza", "daysPerWeek", 1, "exercises", List.of(exercise));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
