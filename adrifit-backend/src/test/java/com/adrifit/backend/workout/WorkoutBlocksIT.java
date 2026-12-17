package com.adrifit.backend.workout;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/** Typed blocks (series types) of routine exercises: storage, derived legacy columns, validation and uses. */
class WorkoutBlocksIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    // ── Round trip ──────────────────────────────────────────────────────────

    @Test
    void allTenTypes_roundTripThroughCreateGetUpdateAndDuplicate() {
        ResponseEntity<Map<String, Object>> created = post("/api/workouts", workout(
                exercise("Jalón al pecho", 0, 1, "Espalda", firstFive()),
                exercise("Curl de bíceps", 1, 1, "Bíceps", lastFive())), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long workoutId = id(created);

        Map<String, Object> got = get("/api/workouts/" + workoutId, trainer).getBody();
        List<Map<String, Object>> exercises = list(got, "exercises");
        assertThat(exercises).hasSize(2);
        assertThat(exercises.get(0)).containsEntry("muscleGroup", "Espalda");
        List<Map<String, Object>> a = list(exercises.get(0), "blocks");
        List<Map<String, Object>> b = list(exercises.get(1), "blocks");
        assertThat(a).extracting(m -> m.get("type")).containsExactly("WARMUP", "NORMAL", "REST_PAUSE", "DROP_SET", "MYO_REPS");
        assertThat(b).extracting(m -> m.get("type")).containsExactly("CLUSTER", "SUPERSET", "ISOMETRIC", "AMRAP", "OTHER");

        // Values kept…
        assertThat(a.get(0)).containsEntry("sets", 1).containsEntry("reps", "12").containsEntry("rir", 1).containsEntry("restSeconds", 90);
        assertThat(a.get(1)).containsEntry("tempoUp", 2).containsEntry("tempoDown", 5).containsEntry("title", "Serie convencional");
        assertThat(a.get(2)).containsEntry("miniSets", List.of(5, 5, 5)).containsEntry("miniRestSeconds", 15)
                .containsEntry("sameWeight", true).containsEntry("rirFinal", 0);
        assertThat(a.get(3)).containsEntry("dropPercent", 20).containsEntry("drops", 2).containsEntry("finalReps", "al fallo");
        assertThat(a.get(4)).containsEntry("activationReps", "12-15").containsEntry("miniSetCount", 4).containsEntry("miniReps", "3-5");
        assertThat(b.get(1)).containsEntry("partnerExercise", "Curl martillo").containsEntry("partnerReps", "12");
        assertThat(b.get(2)).containsEntry("holdSeconds", 30);
        assertThat(b.get(3)).containsEntry("durationSeconds", 300).containsEntry("minReps", 30);
        assertThat(list(b.get(4), "fields")).containsExactly(Map.of("label", "Etiqueta", "value", "valor"));
        // …and the fields a type doesn't use are dropped (sent on purpose in every block).
        assertThat(a.get(0)).doesNotContainKeys("tempoUp", "dropPercent");
        assertThat(a.get(1)).doesNotContainKeys("dropPercent", "miniSets");
        assertThat(a.get(2)).doesNotContainKeys("reps", "rir");
        assertThat(a.get(4)).doesNotContainKeys("restSeconds", "reps");
        assertThat(b.get(2)).doesNotContainKeys("reps", "partnerExercise");
        assertThat(b.get(3)).doesNotContainKeys("sets", "reps");
        assertThat(b.get(4)).doesNotContainKeys("reps", "restSeconds");
        assertThat(jdbc.queryForObject("SELECT blocks_json FROM workout_exercises WHERE exercise_name = 'Jalón al pecho'", String.class))
                .contains("\"miniSets\":[5,5,5]").doesNotContain("\"dropPercent\":30").doesNotContain("\"tempoUp\":9");

        // Update: fewer series in the normal block, without the myo-reps.
        List<Map<String, Object>> fewer = firstFive().subList(0, 4).stream().map(m -> (Map<String, Object>) new HashMap<>(m)).toList();
        fewer.get(1).put("sets", 4);
        ResponseEntity<Map<String, Object>> updated = put("/api/workouts/" + workoutId,
                workout(exercise("Jalón al pecho", 0, 1, "Espalda", fewer)), trainer);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> ex = list(updated.getBody(), "exercises").get(0);
        assertThat(list(ex, "blocks")).hasSize(4);
        assertThat(ex).containsEntry("sets", 8); // 4 normal + 2 rest-pause + 2 drop set

        // Duplicate copies blocks and muscle group.
        ResponseEntity<Map<String, Object>> copy = post("/api/workouts/" + workoutId + "/duplicate", Map.of(), trainer);
        assertThat(copy.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Map<String, Object> copied = list(copy.getBody(), "exercises").get(0);
        assertThat(copied).containsEntry("muscleGroup", "Espalda").containsEntry("sets", 8);
        assertThat(list(copied, "blocks")).isEqualTo(list(ex, "blocks"));
        assertThat(count("SELECT COUNT(DISTINCT blocks_json) FROM workout_exercises")).isEqualTo(1);
    }

    @Test
    void legacyColumnsAreDerivedFromTheBlocks() {
        post("/api/workouts", workout(
                exercise("A", 0, 1, null, firstFive()),
                exercise("B", 1, 1, null, lastFive()),
                exercise("C", 2, 1, null, List.of(
                        block("WARMUP", "sets", 2, "reps", "10", "rir", 3),
                        block("REST_PAUSE", "sets", 2, "miniSets", List.of(6, 4, 3), "miniRestSeconds", 20, "rirFinal", 0, "restSeconds", 150),
                        block("NORMAL", "sets", 2, "reps", "8 - 10", "rir", 1)))), trainer);

        Map<String, Object> a = row("A");
        // sets: normal 2 + rest-pause 2 + drop set 2 + myo-reps without series (1); the warm-up doesn't count
        assertThat(a).containsEntry("sets", 7).containsEntry("reps", 12).containsEntry("rir", 1)
                .containsEntry("rest_seconds", 120).containsEntry("warm_up_sets", "1×12 · RIR 1").containsEntry("approx_reps", "12");

        Map<String, Object> b = row("B");
        // cluster 3 + superset 3 + isometric 3 + AMRAP 1 + other 1; reps = reps per mini-set of the cluster
        assertThat(b).containsEntry("sets", 11).containsEntry("reps", 3).containsEntry("rest_seconds", 120)
                .containsEntry("approx_reps", "4×3");
        assertThat(b.get("rir")).isNull();
        assertThat(b.get("warm_up_sets")).isNull();

        Map<String, Object> c = row("C");
        // rest-pause first: reps = its first mini-set, RIR = its final RIR
        assertThat(c).containsEntry("sets", 4).containsEntry("reps", 6).containsEntry("rir", 0)
                .containsEntry("rest_seconds", 150).containsEntry("warm_up_sets", "2×10 · RIR 3").containsEntry("approx_reps", "6+4+3");
        assertThat(jdbc.queryForObject("SELECT blocks_json FROM workout_exercises WHERE exercise_name = 'C'", String.class))
                .contains("\"reps\":\"8-10\"");
    }

    // ── Validation ──────────────────────────────────────────────────────────

    @Test
    void validationErrorsAreClearAndInSpanish() {
        assertBadRequest(List.of(block("REST_PAUSE", "sets", 2, "restSeconds", 120)),
                "exercises[0].blocks[0].miniSets", "Rest-pause: indica al menos dos mini-series (p. ej. 5 + 5 + 5)");
        assertBadRequest(List.of(block("REST_PAUSE", "miniSets", List.of(8))),
                "exercises[0].blocks[0].miniSets", "Rest-pause: indica al menos dos mini-series (p. ej. 5 + 5 + 5)");
        assertBadRequest(List.of(block("NORMAL", "sets", 3, "reps", "10", "rir", 11)),
                "exercises[0].blocks[0].rir", "El RIR va de 0 a 10");
        assertBadRequest(List.of(block("NORMAL", "sets", 3, "reps", "abc")),
                "exercises[0].blocks[0].reps", "Repeticiones: usa números separados por - o / (p. ej. 12, 8-10 o 12/10/8)");
        assertBadRequest(List.of(block("OTHER")), "exercises[0].blocks[0].fields", "Otro: pon un título o añade al menos un campo");
        assertBadRequest(List.of(block("NORMAL", "reps", "10")), "exercises[0].blocks[0].sets", "Serie lineal: indica el número de series");
        assertBadRequest(List.of(block("DROP_SET", "sets", 2, "reps", "10")),
                "exercises[0].blocks[0].dropPercent", "Drop set: indica el % de reducción del peso");
        assertBadRequest(List.of(block("SUPERSET", "sets", 3, "reps", "10")),
                "exercises[0].blocks[0].partnerExercise", "Superset: indica el ejercicio B");
        assertBadRequest(List.of(block("AMRAP", "minReps", 20)), "exercises[0].blocks[0].durationSeconds", "AMRAP: indica el tiempo");
        // A logged set takes up to 200 reps: an AMRAP asking for more could never be logged.
        assertBadRequest(List.of(block("AMRAP", "durationSeconds", 600, "minReps", 250)),
                "exercises[0].blocks[0].minReps", "Las reps mínimas van de 1 a 200");
        // Warm-ups are not logged: an exercise needs a working block.
        assertBadRequest(List.of(block("WARMUP", "sets", 2, "reps", "12")),
                "exercises[0].workBlockGiven", "Añade al menos un bloque de trabajo: las aproximaciones no cuentan como serie");

        List<Map<String, Object>> nine = new ArrayList<>();
        for (int i = 0; i < 9; i++) {
            nine.add(block("NORMAL", "sets", 1, "reps", "10"));
        }
        assertBadRequest(nine, "exercises[0].blocks", "Máximo 8 bloques por ejercicio");

        // Without blocks the series are required (older app versions send them).
        Map<String, Object> noSets = new HashMap<>(Map.of("exerciseName", "Press", "orderIndex", 0));
        ResponseEntity<Map<String, Object>> r = post("/api/workouts", workout(noSets), trainer);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(r.getBody()).containsEntry("message", "Indica las series del ejercicio o añade al menos un bloque");

        // Unknown series type
        ResponseEntity<Map<String, Object>> unknown = post("/api/workouts",
                workout(exercise("Press", 0, 1, null, List.of(block("FOO", "sets", 1)))), trainer);
        assertThat(unknown.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(count("SELECT COUNT(*) FROM workouts")).isZero();
    }

    // ── Exercises saved without blocks ──────────────────────────────────────

    @Test
    void legacyExercisesGetDerivedBlocks() {
        Map<String, Object> parsed = new HashMap<>(Map.of("exerciseName", "Press banca", "sets", 4, "reps", 8, "rir", 2,
                "restSeconds", 90, "orderIndex", 0, "warmUpSets", "1 × 12 (RIR 3)", "approxReps", "8-10"));
        Map<String, Object> free = new HashMap<>(Map.of("exerciseName", "Peso muerto", "sets", 5, "reps", 6, "orderIndex", 1,
                "warmUpSets", "Varias hasta acercarte a 12", "approxReps", "5+5+5 · 12"));
        Map<String, Object> plain = new HashMap<>(Map.of("exerciseName", "Remo", "sets", 3, "orderIndex", 2));
        Long workoutId = id(post("/api/workouts", workout(parsed, free, plain), trainer));
        assertThat(count("SELECT COUNT(*) FROM workout_exercises WHERE blocks_json IS NOT NULL")).isZero();

        List<Map<String, Object>> exercises = list(get("/api/workouts/" + workoutId, trainer).getBody(), "exercises");
        List<Map<String, Object>> first = list(exercises.get(0), "blocks");
        assertThat(first).hasSize(2);
        assertThat(first.get(0)).containsEntry("type", "WARMUP").containsEntry("sets", 1).containsEntry("reps", "12").containsEntry("rir", 3);
        assertThat(first.get(1)).containsEntry("type", "NORMAL").containsEntry("sets", 4).containsEntry("reps", "8-10")
                .containsEntry("rir", 2).containsEntry("restSeconds", 90);
        assertThat(exercises.get(0)).containsEntry("sets", 4).containsEntry("warmUpSets", "1 × 12 (RIR 3)");

        List<Map<String, Object>> second = list(exercises.get(1), "blocks");
        assertThat(second.get(0)).containsEntry("type", "WARMUP").containsEntry("note", "Varias hasta acercarte a 12");
        assertThat(second.get(1)).containsEntry("sets", 5).containsEntry("reps", "6").containsEntry("note", "Reps: 5+5+5 · 12");

        assertThat(list(exercises.get(2), "blocks")).containsExactly(Map.of("type", "NORMAL", "sets", 3));

        // The derived blocks can be sent back as they are (the editor does it when saving).
        List<Map<String, Object>> resend = new ArrayList<>();
        for (int i = 0; i < exercises.size(); i++) {
            Map<String, Object> e = exercises.get(i);
            resend.add(exercise((String) e.get("exerciseName"), i, null, null, list(e, "blocks")));
        }
        ResponseEntity<Map<String, Object>> saved = put("/api/workouts/" + workoutId, workout(resend.toArray(Map[]::new)), trainer);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(list(saved.getBody(), "exercises")).extracting(e -> e.get("sets")).containsExactly(4, 5, 3);
    }

    @Test
    void freeTextWarmUp_keepsItsLeadingNumberAsTheSets() {
        Map<String, Object> free = new HashMap<>(Map.of("exerciseName", "Sentadilla", "sets", 4, "orderIndex", 0,
                "warmUpSets", "3 aproximaciones progresivas"));
        Long workoutId = id(post("/api/workouts", workout(free), trainer));
        List<Map<String, Object>> blocks = list(list(get("/api/workouts/" + workoutId, trainer).getBody(), "exercises").get(0), "blocks");
        assertThat(blocks.get(0)).containsEntry("type", "WARMUP").containsEntry("sets", 3)
                .containsEntry("note", "3 aproximaciones progresivas");
    }

    @Test
    void savingWithoutBlocks_fromAnOlderApp_neverDropsTheStoredBlocks() {
        Long workoutId = id(post("/api/workouts", workout(exercise("Jalón", 0, 1, null, firstFive())), trainer));
        String stored = jdbc.queryForObject("SELECT blocks_json FROM workout_exercises WHERE exercise_name = 'Jalón'", String.class);

        // The previous editor sends only the legacy columns.
        Map<String, Object> legacy = new HashMap<>(Map.of("exerciseName", "Jalón", "sets", 7, "reps", 10, "orderIndex", 0));
        ResponseEntity<Map<String, Object>> r = put("/api/workouts/" + workoutId, workout(legacy), trainer);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) r.getBody().get("message")).contains("recarga la página");
        assertThat(jdbc.queryForObject("SELECT blocks_json FROM workout_exercises WHERE exercise_name = 'Jalón'", String.class))
                .isEqualTo(stored);

        // A routine that never had blocks can still be saved that way.
        Long legacyId = id(post("/api/workouts", workout(new HashMap<>(Map.of("exerciseName", "Remo", "sets", 3, "orderIndex", 0))), trainer));
        assertThat(put("/api/workouts/" + legacyId, workout(new HashMap<>(Map.of("exerciseName", "Remo", "sets", 4, "orderIndex", 0))), trainer)
                .getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void unreadableStoredBlocksNeverBreakAReadingAndFallBackToTheColumns() {
        Long workoutId = id(post("/api/workouts", workout(exercise("Press", 0, 1, null, firstFive())), trainer));
        jdbc.update("UPDATE workout_exercises SET blocks_json = '{not json' WHERE exercise_name = 'Press'");
        ResponseEntity<Map<String, Object>> r = get("/api/workouts/" + workoutId, trainer);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> blocks = list(list(r.getBody(), "exercises").get(0), "blocks");
        assertThat(blocks).extracting(b -> b.get("type")).containsExactly("WARMUP", "NORMAL");
        assertThat(blocks.get(1)).containsEntry("sets", 7);
    }

    // ── Series encadenadas ──────────────────────────────────────────────────

    @Test
    void chainedSets_keepTheirStretchesInOrder_throughSaveReloadEditAndPdf() throws Exception {
        List<Map<String, Object>> chain = List.of(
                segment("reps", "10", "restSeconds", 10, "load", "60 kg"),
                segment("reps", "3", "restSeconds", 15),
                segment("reps", " 8 ", "restSeconds", 10, "load", "50 kg", "note", "  "),
                segment("reps", "3", "restSeconds", 15),
                segment("reps", "6", "restSeconds", 30, "rir", 1, "tempoDown", 3, "note", "Controla la bajada"),
                // A rest after the last stretch means nothing: it is dropped.
                segment("reps", "8", "restSeconds", 45));
        Long clientId = createClient(trainer, "lucia", "lucia@mail.com", "lucia12345");
        Long workoutId = id(post("/api/workouts", workout(
                exercise("Prensa", 0, 1, "Cuádriceps", List.of(
                        block("WARMUP", "sets", 1, "reps", "12", "rir", 3, "restSeconds", 90),
                        block("CHAINED", "segments", chain, "sameWeight", false, "restSeconds", 120, "sets", 4, "reps", "10"))),
                exercise("Jalón al pecho", 1, 1, "Espalda", firstFive())), trainer));

        Map<String, Object> got = get("/api/workouts/" + workoutId, trainer).getBody();
        Map<String, Object> prensa = list(got, "exercises").get(0);
        Map<String, Object> chained = list(prensa, "blocks").get(1);
        assertThat(chained).containsEntry("type", "CHAINED").containsEntry("sameWeight", false).containsEntry("restSeconds", 120)
                .doesNotContainKeys("sets", "reps");
        List<Map<String, Object>> segments = list(chained, "segments");
        assertThat(segments).extracting(m -> m.get("reps")).containsExactly("10", "3", "8", "3", "6", "8");
        assertThat(segments).extracting(m -> m.get("restSeconds")).containsExactly(10, 15, 10, 15, 30, null);
        assertThat(segments).extracting(m -> m.get("load")).containsExactly("60 kg", null, "50 kg", null, null, null);
        assertThat(segments.get(4)).containsEntry("rir", 1).containsEntry("tempoDown", 3).containsEntry("note", "Controla la bajada")
                .doesNotContainKey("tempoUp");
        assertThat(segments.get(2)).doesNotContainKey("note");
        // One logged row per stretch; reps and approximate reps from the chain.
        assertThat(prensa).containsEntry("sets", 6);
        assertThat(row("Prensa")).containsEntry("reps", 10).containsEntry("rest_seconds", 120).containsEntry("approx_reps", "10+3+8+3+6+8");

        // Saved again as it came (what the editor does): nothing changes, the other exercise neither.
        List<String> before = blocksJson();
        ResponseEntity<Map<String, Object>> same = put("/api/workouts/" + workoutId, workout(
                exercise("Prensa", 0, 1, "Cuádriceps", list(prensa, "blocks")),
                exercise("Jalón al pecho", 1, 1, "Espalda", list(list(got, "exercises").get(1), "blocks"))), trainer);
        assertThat(same.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(blocksJson()).isEqualTo(before);

        // Same load throughout: only the first stretch keeps one.
        Map<String, Object> sameLoad = new LinkedHashMap<>(chained);
        sameLoad.put("sameWeight", true);
        Map<String, Object> edited = list(put("/api/workouts/" + workoutId, workout(
                exercise("Prensa", 0, 1, "Cuádriceps", List.of(sameLoad))), trainer).getBody(), "exercises").get(0);
        assertThat(list(list(edited, "blocks").get(0), "segments")).extracting(m -> m.get("load"))
                .containsExactly("60 kg", null, null, null, null, null);

        ResponseEntity<byte[]> pdf = rest.exchange("/api/workouts/" + workoutId + "/pdf/" + clientId, HttpMethod.GET, auth(trainer), byte[].class);
        assertThat(pdf.getStatusCode()).isEqualTo(HttpStatus.OK);
        PdfReader reader = new PdfReader(pdf.getBody());
        String text = new PdfTextExtractor(reader).getTextFromPage(1).replaceAll("[\\s\\u2002]+", "");
        reader.close();
        assertThat(text).contains(noSpaces("Series encadenadas 6 tramos · misma carga · 120 s al terminar"))
                .contains(noSpaces("Tramo 1: 10 reps · 60 kg · descanso 10 s"))
                .contains(noSpaces("Tramo 5: 6 reps · RIR 1"))
                .contains(noSpaces("descanso 30 s · Controla la bajada"))
                .contains(noSpaces("Tramo 6: 8 reps · último tramo"));
    }

    @Test
    void chainedSets_needTwoStretchesWithTheirReps() {
        assertBadRequest(List.of(block("CHAINED", "segments", List.of(segment("reps", "10")))),
                "exercises[0].blocks[0].segments", "Series encadenadas: añade al menos dos tramos");
        assertBadRequest(List.of(block("CHAINED", "segments", List.of(segment("reps", "10", "restSeconds", 10), segment("restSeconds", 5)))),
                "exercises[0].blocks[0].segments[1].reps", "Series encadenadas: indica las repeticiones de cada tramo");
        assertBadRequest(List.of(block("CHAINED", "segments", List.of(segment("reps", "10", "restSeconds", 1000), segment("reps", "8")))),
                "exercises[0].blocks[0].segments[0].restSeconds", "El descanso de un tramo va de 0 a 900 segundos");
        List<Map<String, Object>> many = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            many.add(segment("reps", "5"));
        }
        assertBadRequest(List.of(block("CHAINED", "segments", many)),
                "exercises[0].blocks[0].segments", "Series encadenadas: 20 tramos como máximo");
        assertThat(count("SELECT COUNT(*) FROM workouts")).isZero();
    }

    // ── Client: routine, log template, logging and PDF ──────────────────────

    @Test
    void clientSeesBlocks_templateHasThem_andLogsUpToTheDerivedSets() throws Exception {
        Long clientId = createClient(trainer, "lucia", "lucia@mail.com", "lucia12345");
        String client = login("lucia", "lucia12345");
        Long workoutId = id(post("/api/workouts", workout(
                exercise("Jalón al pecho", 0, 1, "Espalda", List.of(
                        block("WARMUP", "sets", 1, "reps", "12", "rir", 1, "restSeconds", 90),
                        block("REST_PAUSE", "sets", 2, "miniSets", List.of(5, 5, 5), "miniRestSeconds", 15, "sameWeight", true,
                                "rirFinal", 0, "restSeconds", 120),
                        block("NORMAL", "sets", 2, "reps", "12", "rir", 1, "tempoUp", 2, "tempoDown", 5, "restSeconds", 120))),
                exercise("Curl femoral", 1, 1, "Femoral", List.of(
                        block("SUPERSET", "partnerExercise", "Curl martillo", "sets", 3, "reps", "10", "partnerReps", "12",
                                "restSeconds", 90)))), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);

        Map<String, Object> mine = get("/api/workouts/me", client).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> routine = (Map<String, Object>) mine.get("workout");
        Map<String, Object> jalon = list(routine, "exercises").get(0);
        assertThat(jalon).containsEntry("muscleGroup", "Espalda").containsEntry("sets", 4);
        assertThat(list(jalon, "blocks")).extracting(b -> b.get("type")).containsExactly("WARMUP", "REST_PAUSE", "NORMAL");

        List<Map<String, Object>> days = getList("/api/workout-logs/me/days", client).getBody();
        assertThat(days.get(0)).containsEntry("totalSets", 7);

        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        Map<String, Object> first = list(template, "exercises").get(0);
        assertThat(first).containsEntry("sets", 4).containsEntry("muscleGroup", "Espalda").containsEntry("targetReps", 5);
        assertThat(list(first, "blocks")).hasSize(3);
        Long jalonId = ((Number) first.get("exerciseId")).longValue();

        List<Map<String, Object>> sets = new ArrayList<>();
        for (int s = 1; s <= 4; s++) {
            sets.add(Map.of("exerciseId", jalonId, "setNumber", s, "weightKg", 50, "reps", 10, "rir", 1));
        }
        ResponseEntity<Map<String, Object>> logged = post("/api/workout-logs/me",
                Map.of("performedOn", LocalDate.now().toString(), "dayNumber", 1, "sets", sets), client);
        assertThat(logged.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(logged.getBody()).containsEntry("totalSets", 4);

        ResponseEntity<Map<String, Object>> tooMany = post("/api/workout-logs/me", Map.of("performedOn", LocalDate.now().minusDays(1).toString(),
                "dayNumber", 1, "sets", List.of(Map.of("exerciseId", jalonId, "setNumber", 5, "weightKg", 50, "rir", 1))), client);
        assertThat(tooMany.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) tooMany.getBody().get("message")).isEqualTo("Jalón al pecho solo tiene 4 series");

        ResponseEntity<byte[]> pdf = rest.exchange("/api/workouts/" + workoutId + "/pdf/" + clientId, HttpMethod.GET, auth(trainer), byte[].class);
        assertThat(pdf.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(pdf.getHeaders().getContentType()).isEqualTo(MediaType.APPLICATION_PDF);
        PdfReader reader = new PdfReader(pdf.getBody());
        // Lines wrap inside the cards and the block type is a pill of its own: compare without whitespace.
        String text = new PdfTextExtractor(reader).getTextFromPage(1).replaceAll("[\\s\\u2002]+", "");
        reader.close();
        assertThat(text).contains(noSpaces("Aproximaciones 1 × 12 · RIR 1 · 90 s"))
                .contains(noSpaces("Rest-pause 2 series · 5+5+5 reps · 15 s entre mini-series · mismo peso · RIR final 0 · 120 s"))
                .contains(noSpaces("Superset con Curl martillo 3 × 10 + 12 · 90 s"))
                .contains("Espalda");
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Warm-up, normal, rest-pause, drop set, myo-reps — each with a field its type doesn't use. */
    private static List<Map<String, Object>> firstFive() {
        return List.of(
                block("WARMUP", "sets", 1, "reps", "12", "rir", 1, "restSeconds", 90, "tempoUp", 9),
                block("NORMAL", "title", "Serie convencional", "sets", 2, "reps", "12", "rir", 1, "tempoUp", 2, "tempoDown", 5,
                        "restSeconds", 120, "dropPercent", 30),
                block("REST_PAUSE", "sets", 2, "miniSets", List.of(5, 5, 5), "miniRestSeconds", 15, "sameWeight", true,
                        "rirFinal", 0, "restSeconds", 120, "reps", "10", "rir", 3),
                block("DROP_SET", "sets", 2, "reps", "10", "dropPercent", 20, "drops", 2, "finalReps", "al fallo",
                        "restSeconds", 90, "miniSets", List.of(1, 2)),
                block("MYO_REPS", "activationReps", "12-15", "miniSetCount", 4, "miniReps", "3-5", "miniRestSeconds", 5,
                        "restSeconds", 60, "reps", "8"));
    }

    /** Cluster, superset, isometric, AMRAP, other — each with a field its type doesn't use. */
    private static List<Map<String, Object>> lastFive() {
        return List.of(
                block("CLUSTER", "sets", 3, "miniSetCount", 4, "miniReps", "3", "miniRestSeconds", 15, "restSeconds", 120, "rir", 2),
                block("SUPERSET", "partnerExercise", "Curl martillo", "sets", 3, "reps", "10", "partnerReps", "12",
                        "restSeconds", 90, "holdSeconds", 30),
                block("ISOMETRIC", "holdSeconds", 30, "sets", 3, "restSeconds", 60, "reps", "10", "partnerExercise", "X"),
                block("AMRAP", "durationSeconds", 300, "minReps", 30, "restSeconds", 120, "sets", 4, "reps", "10"),
                block("OTHER", "fields", List.of(Map.of("label", "Etiqueta", "value", "valor")), "reps", "10", "restSeconds", 60));
    }

    private static Map<String, Object> block(String type, Object... kv) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("type", type);
        for (int i = 0; i < kv.length; i += 2) {
            b.put((String) kv[i], kv[i + 1]);
        }
        return b;
    }

    private List<String> blocksJson() {
        return jdbc.queryForList("SELECT blocks_json FROM workout_exercises ORDER BY exercise_name", String.class);
    }

    private static Map<String, Object> segment(Object... kv) {
        Map<String, Object> s = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) {
            s.put((String) kv[i], kv[i + 1]);
        }
        return s;
    }

        private static Map<String, Object> exercise(String name, int order, Integer day, String muscle, List<Map<String, Object>> blocks) {
        Map<String, Object> e = new HashMap<>();
        e.put("exerciseName", name);
        e.put("orderIndex", order);
        e.put("dayNumber", day);
        e.put("dayName", day != null ? "Torso" : null);
        e.put("muscleGroup", muscle);
        e.put("blocks", blocks);
        return e;
    }

    @SafeVarargs
    private static Map<String, Object> workout(Map<String, Object>... exercises) {
        return Map.of("name", "Rutina con bloques", "daysPerWeek", 1, "exercises", List.of(exercises));
    }

    private void assertBadRequest(List<Map<String, Object>> blocks, String field, String message) {
        ResponseEntity<Map<String, Object>> r = post("/api/workouts", workout(exercise("Press", 0, 1, null, blocks)), trainer);
        assertThat(r.getStatusCode()).as(field).isEqualTo(HttpStatus.BAD_REQUEST);
        @SuppressWarnings("unchecked")
        Map<String, String> fields = (Map<String, String>) r.getBody().get("fieldErrors");
        assertThat(fields).containsEntry(field, message);
        assertThat(r.getBody()).containsEntry("message", message);
    }

    private Map<String, Object> row(String exercise) {
        return jdbc.queryForMap("SELECT sets, reps, rir, rest_seconds, warm_up_sets, approx_reps FROM workout_exercises WHERE exercise_name = ?",
                exercise);
    }

    private static String noSpaces(String s) {
        return s.replaceAll("\\s+", "");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
