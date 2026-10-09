package com.adrifit.backend.diet;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Target of each diet day (diet editor, mockup 09): optional kcal and grams of protein, carbs and fat, saved
 * with the diet (POST / PUT /api/trainer/diets), copied by "Duplicar" and sent wherever the day is sent.
 */
class DietDayTargetsIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void create_savesTheTargetOfEachDay_andADayWithoutTargetHasNone() {
        Map<String, Object> body = Map.of("name", "Definición 1.950 kcal", "days", List.of(
                day("Entreno", 1950, 150, 205, 55),
                day("Descanso", null, null, null, null)));

        ResponseEntity<Map<String, Object>> created = post("/api/trainer/diets", body, trainer);

        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        List<Map<String, Object>> days = days(created.getBody());
        assertThat(days.get(0)).containsEntry("targetKcal", 1950).containsEntry("targetProteinG", 150)
                .containsEntry("targetCarbsG", 205).containsEntry("targetFatG", 55);
        assertThat(days.get(1)).containsEntry("targetKcal", null).containsEntry("targetProteinG", null)
                .containsEntry("targetCarbsG", null).containsEntry("targetFatG", null);

        // Read again: stored, not only echoed.
        List<Map<String, Object>> read = days(get("/api/trainer/diets/" + id(created), trainer).getBody());
        assertThat(read.get(0)).containsEntry("targetKcal", 1950).containsEntry("targetFatG", 55);
        assertThat(count("SELECT COUNT(*) FROM diet_days WHERE target_kcal = 1950 AND target_protein_g = 150 "
                + "AND target_carbs_g = 205 AND target_fat_g = 55")).isEqualTo(1);
    }

    @Test
    void update_changesAndRemovesTargets_andOnlySomeOfThemCanBeSet() {
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Volumen", "days", List.of(
                day("Entreno", 2800, 170, 380, 70), day("Descanso", 2500, 170, 300, 75))), trainer));

        Map<String, Object> body = Map.of("name", "Volumen", "days", List.of(
                day("Entreno", 2900, 175, 390, 72),
                // Only the protein: the rest of the target is left empty.
                day("Descanso", null, 170, null, null)));
        ResponseEntity<Map<String, Object>> updated = put("/api/trainer/diets/" + dietId, body, trainer);

        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> days = days(get("/api/trainer/diets/" + dietId, trainer).getBody());
        assertThat(days.get(0)).containsEntry("targetKcal", 2900).containsEntry("targetProteinG", 175)
                .containsEntry("targetCarbsG", 390).containsEntry("targetFatG", 72);
        assertThat(days.get(1)).containsEntry("targetKcal", null).containsEntry("targetProteinG", 170)
                .containsEntry("targetCarbsG", null).containsEntry("targetFatG", null);
    }

    @Test
    void duplicate_copiesTheTargets() {
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Mantenimiento", "days", List.of(
                day("Día tipo", 2200, 140, 260, 70))), trainer));

        ResponseEntity<Map<String, Object>> copy = post("/api/trainer/diets/" + dietId + "/duplicate", Map.of(), trainer);

        assertThat(copy.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(days(copy.getBody()).get(0)).containsEntry("name", "Día tipo").containsEntry("targetKcal", 2200)
                .containsEntry("targetProteinG", 140).containsEntry("targetCarbsG", 260).containsEntry("targetFatG", 70);
    }

    @Test
    void invalidTargets_areRejected_withoutChangingTheDiet() {
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Definición", "days", List.of(
                day("Entreno", 1950, 150, 205, 55))), trainer));

        for (Map<String, Object> bad : List.of(day("Entreno", -1, null, null, null), day("Entreno", 20001, null, null, null),
                day("Entreno", null, -5, null, null), day("Entreno", null, null, 2001, null), day("Entreno", null, null, null, -1))) {
            ResponseEntity<Map<String, Object>> response =
                    put("/api/trainer/diets/" + dietId, Map.of("name", "Definición", "days", List.of(bad)), trainer);
            assertThat(response.getStatusCode()).as(bad.toString()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat((String) response.getBody().get("message")).as(bad.toString()).startsWith("El objetivo de");
        }
        // A day without a name is a 400 with its own message (before, an error of the database).
        ResponseEntity<Map<String, Object>> noName =
                put("/api/trainer/diets/" + dietId, Map.of("name", "Definición", "days", List.of(day(" ", null, null, null, null))), trainer);
        assertThat(noName.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(noName.getBody()).containsEntry("message", "Ponle nombre a cada día de la dieta");

        assertThat(days(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(0))
                .containsEntry("name", "Entreno").containsEntry("targetKcal", 1950).containsEntry("targetFatG", 55);
    }

    @Test
    void theClientSeesTheTargetOfHisDiet_andTheOtherSpaceCannotReachIt() {
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Definición", "days", List.of(
                day("Entreno", 1950, 150, 205, 55))), trainer));
        Long laura = createClient(trainer, "laura", "laura@mail.com", "secret123");
        assertThat(post("/api/clients/" + laura + "/diets/assign", Map.of("dietId", dietId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);

        ResponseEntity<Map<String, Object>> mine = get("/api/client/diet", login("laura", "secret123"));
        assertThat(mine.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        Map<String, Object> diet = (Map<String, Object>) mine.getBody().get("diet");
        assertThat(days(diet).get(0)).containsEntry("targetKcal", 1950).containsEntry("targetProteinG", 150);

        // The trainer of the test space neither reads nor changes it.
        String test = testTrainer();
        assertThat(get("/api/trainer/diets/" + dietId, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(put("/api/trainer/diets/" + dietId, Map.of("name", "Definición", "days", List.of(
                day("Entreno", 1000, 10, 10, 10))), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(days(get("/api/trainer/diets/" + dietId, trainer).getBody()).get(0)).containsEntry("targetKcal", 1950);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    /** The trainer of the test space (users with role TRAINER survive the cleanup between tests). */
    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", "trainer-pruebas") == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    "trainer-pruebas", "pruebas@adrifit.com", passwordEncoder.encode("pruebas-123"));
        }
        return login("trainer-pruebas", "pruebas-123");
    }

    private static Map<String, Object> day(String name, Integer kcal, Integer protein, Integer carbs, Integer fat) {
        Map<String, Object> day = new HashMap<>();
        day.put("name", name);
        day.put("targetKcal", kcal);
        day.put("targetProteinG", protein);
        day.put("targetCarbsG", carbs);
        day.put("targetFatG", fat);
        day.put("meals", List.of(Map.of("name", "Desayuno", "foods", List.of(
                Map.of("foodName", "Copos de avena", "quantity", 60, "unit", "g", "calories", 224)))));
        return day;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> days(Map<String, Object> diet) {
        return (List<Map<String, Object>>) diet.get("days");
    }
}
