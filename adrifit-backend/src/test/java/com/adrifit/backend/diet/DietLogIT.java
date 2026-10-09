package com.adrifit.backend.diet;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;

/**
 * "Mi dieta": the client marks the meals it has eaten and swaps foods for an alternative, only for that
 * date, and the trainer sees it day by day (also after editing the diet, by name).
 */
class DietLogIT extends AbstractIntegrationTest {

    /** The server's clock zone (ClockConfig). */
    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");

    private String trainer;
    private Long clientId;
    private String client;
    private Long dietId;
    private LocalDate today;

    // Ids of the assigned diet (from GET /api/client/diet).
    private Long breakfast;
    private Long lunch;
    private Long dinner;
    private Long oats;
    private Long breadForOats;
    private Long chicken;
    private Long hake;
    private Long turkey;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "laura-log", "laura-log@mail.com", "laura12345");
        client = login("laura-log", "laura12345");
        dietId = id(post("/api/trainer/diets", diet("Definición"), trainer));
        assertThat(post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        today = LocalDate.now(MADRID);
        readIds();
    }

    @Test
    void client_marksMealsAndSwapsFoods_onlyForThatDate() {
        assertThat(myLog(today)).containsEntry("date", today.toString());
        assertThat(meals(myLog(today))).isEmpty();
        assertThat(swaps(myLog(null))).isEmpty();

        Map<String, Object> afterMark = ok(mark(today, breakfast, true));
        assertThat(meals(afterMark)).extracting(m -> num(m, "mealId")).containsExactly(breakfast);
        assertThat(meals(afterMark).get(0).get("doneAt")).isNotNull();
        // A second tap (or another phone) does not add it twice.
        ok(mark(today, breakfast, true));
        ok(mark(today, lunch, true));
        assertThat(count("SELECT COUNT(*) FROM diet_meal_logs WHERE client_id = ?", clientId)).isEqualTo(2);

        ok(swap(today, chicken, hake));
        Map<String, Object> swapped = ok(swap(today, chicken, turkey));   // another alternative replaces it
        assertThat(swaps(swapped)).hasSize(1).first()
                .satisfies(s -> assertThat(num(s, "foodId")).isEqualTo(chicken))
                .satisfies(s -> assertThat(num(s, "alternativeId")).isEqualTo(turkey));
        assertThat(count("SELECT COUNT(*) FROM diet_food_swaps WHERE client_id = ? AND food_name = 'Pechuga de pollo' "
                + "AND alternative_name = 'Pavo'", clientId)).isEqualTo(1);

        // Only for that date: yesterday and tomorrow have nothing.
        assertThat(meals(myLog(today.minusDays(1)))).isEmpty();
        assertThat(swaps(myLog(today.plusDays(1)))).isEmpty();
        // Yesterday can still be fixed, on its own.
        assertThat(meals(ok(mark(today.minusDays(1), dinner, true)))).extracting(m -> num(m, "mealId")).containsExactly(dinner);
        assertThat(meals(myLog(today))).extracting(m -> num(m, "mealId")).containsExactly(breakfast, lunch);

        // Unmark and put the original back.
        Map<String, Object> undone = ok(mark(today, breakfast, false));
        assertThat(meals(undone)).extracting(m -> num(m, "mealId")).containsExactly(lunch);
        ok(mark(today, breakfast, false));   // nothing to remove: still fine
        Map<String, Object> back = ok(swap(today, chicken, null));
        assertThat(swaps(back)).isEmpty();
        assertThat(count("SELECT COUNT(*) FROM diet_food_swaps WHERE client_id = ?", clientId)).isZero();
    }

    @Test
    void onlyWhatIsInTheActiveDiet_andRecentDates() {
        // A meal / food of another diet (not assigned to her).
        Long otherDiet = id(post("/api/trainer/diets", diet("Otra"), trainer));
        Map<String, Object> other = get("/api/trainer/diets/" + otherDiet, trainer).getBody();
        Long otherMeal = num(mealsOf(other).get(0), "id");
        Long otherFood = num(foodsOf(mealsOf(other).get(0)).get(0), "id");
        assertThat(mark(today, otherMeal, true).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(swap(today, otherFood, null).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        // The alternative of another food.
        assertThat(swap(today, chicken, breadForOats).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        // A meal or a food, not both, not none; and whether it is done.
        Map<String, Object> both = new HashMap<>(Map.of("date", today.toString(), "mealId", breakfast, "done", true, "foodId", oats));
        assertThat(put("/api/client/diet/log", both, client).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(put("/api/client/diet/log", Map.of("date", today.toString()), client).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(put("/api/client/diet/log", Map.of("date", today.toString(), "mealId", breakfast), client).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(put("/api/client/diet/log", Map.of("mealId", breakfast, "done", true), client).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);

        // Today, one day ahead (time zones) and the last 7 days; nothing else.
        assertThat(mark(today.plusDays(1), breakfast, true).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(mark(today.minusDays(7), breakfast, true).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(mark(today.plusDays(2), breakfast, true).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(mark(today.minusDays(8), breakfast, true).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(count("SELECT COUNT(*) FROM diet_meal_logs WHERE client_id = ?", clientId)).isEqualTo(2);

        // The trainer can't use the client's endpoints, nor a client the trainer's.
        assertThat(status(HttpMethod.GET, "/api/client/diet/log", null, trainer)).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(status(HttpMethod.GET, "/api/clients/" + clientId + "/diets/log", null, client)).isEqualTo(HttpStatus.FORBIDDEN);

        // Without a diet.
        createClient(trainer, "sin-dieta", "sin-dieta@mail.com", "secret123");
        String noDiet = login("sin-dieta", "secret123");
        assertThat(put("/api/client/diet/log", Map.of("date", today.toString(), "mealId", breakfast, "done", true), noDiet)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(meals(get("/api/client/diet/log", noDiet).getBody())).isEmpty();
    }

    @Test
    void trainer_seesEachDay_alsoAfterEditingTheDiet() {
        ok(mark(today, breakfast, true));
        ok(mark(today, lunch, true));
        ok(swap(today, chicken, hake));
        ok(mark(today.minusDays(2), dinner, true));

        List<Map<String, Object>> days = trainerLog("?from=" + today.minusDays(3) + "&to=" + today);
        assertThat(days).extracting(d -> d.get("date")).containsExactly(today.minusDays(2).toString(), today.toString());
        Map<String, Object> todayLog = days.get(1);
        assertThat(todayLog).containsEntry("mealsDone", 2).containsEntry("dayMealCount", 2);
        assertThat(meals(todayLog)).extracting(m -> m.get("mealName") + " · " + m.get("dayName"))
                .containsExactly("Desayuno · Entreno", "Comida · Entreno");
        assertThat(swaps(todayLog)).extracting(s -> s.get("foodName") + " → " + s.get("alternativeName"))
                .containsExactly("Pechuga de pollo → Lomo de merluza");
        assertThat(days.get(0)).containsEntry("mealsDone", 1).containsEntry("dayMealCount", 1);
        // Default: the last 7 days up to today.
        assertThat(trainerLog("")).extracting(d -> d.get("date")).containsExactly(today.minusDays(2).toString(), today.toString());
        assertThat(trainerLog("?from=" + today.minusDays(1) + "&to=" + today.minusDays(1))).isEmpty();
        assertThat(status(HttpMethod.GET, "/api/clients/" + clientId + "/diets/log?from=" + today + "&to=" + today.minusDays(1),
                null, trainer)).isEqualTo(HttpStatus.CONFLICT);
        assertThat(status(HttpMethod.GET, "/api/clients/" + clientId + "/diets/log?from=" + today.minusYears(2) + "&to=" + today,
                null, trainer)).isEqualTo(HttpStatus.CONFLICT);

        // The editor recreates the meals: the log keeps the names, without the link; nothing is deleted.
        assertThat(put("/api/trainer/diets/" + dietId, diet("Definición 2"), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> edited = trainerLog("?from=" + today + "&to=" + today).get(0);
        assertThat(meals(edited)).extracting(m -> m.get("mealName")).containsExactly("Desayuno", "Comida");
        assertThat(meals(edited)).allSatisfy(m -> assertThat(m.get("mealId")).isNull());
        assertThat(swaps(edited)).allSatisfy(s -> assertThat(s.get("foodId")).isNull());
        // The client's day starts again with the new meals.
        Map<String, Object> mine = myLog(today);
        assertThat(meals(mine)).isEmpty();
        assertThat(swaps(mine)).isEmpty();
    }

    @Test
    void testSpace_trainerOnlySeesHisOwnClients_andDeletingTheClientDeletesTheLog() {
        String testTrainer = "trainer-pruebas";
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", testTrainer) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    testTrainer, "pruebas@adrifit.com", passwordEncoder.encode("pruebas-123"));
        }
        String test = login(testTrainer, "pruebas-123");
        Long testClientId = createClient(test, "prueba-log", "prueba-log@mail.com", "secret123");
        String testClient = login("prueba-log", "secret123");
        Long testDiet = id(post("/api/trainer/diets", diet("Dieta de prueba"), test));
        assertThat(post("/api/clients/" + testClientId + "/diets/assign", Map.of("dietId", testDiet), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        Map<String, Object> cd = get("/api/client/diet", testClient).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> testDietBody = (Map<String, Object>) cd.get("diet");
        Long testMeal = num(mealsOf(testDietBody).get(0), "id");
        assertThat(put("/api/client/diet/log", Map.of("date", today.toString(), "mealId", testMeal, "done", true), testClient)
                .getStatusCode()).isEqualTo(HttpStatus.OK);
        // A test client can't touch the real client's diet either.
        assertThat(put("/api/client/diet/log", Map.of("date", today.toString(), "mealId", breakfast, "done", true), testClient)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        ok(mark(today, breakfast, true));

        assertThat(status(HttpMethod.GET, "/api/clients/" + clientId + "/diets/log", null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/clients/" + testClientId + "/diets/log", null, trainer)).isEqualTo(HttpStatus.NOT_FOUND);
        ResponseEntity<List<Map<String, Object>>> own = getList("/api/clients/" + testClientId + "/diets/log", test);
        assertThat(own.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(own.getBody()).hasSize(1);
        assertThat(trainerLog("")).hasSize(1);

        ok(swap(today, chicken, hake));
        assertThat(delete("/api/clients/" + clientId, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(count("SELECT COUNT(*) FROM diet_meal_logs WHERE client_id = ?", clientId)).isZero();
        assertThat(count("SELECT COUNT(*) FROM diet_food_swaps WHERE client_id = ?", clientId)).isZero();
        assertThat(count("SELECT COUNT(*) FROM diet_meal_logs WHERE client_id = ?", testClientId)).isEqualTo(1);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private void readIds() {
        Map<String, Object> cd = get("/api/client/diet", client).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> diet = (Map<String, Object>) cd.get("diet");
        List<Map<String, Object>> meals = mealsOf(diet);
        breakfast = num(meals.get(0), "id");
        lunch = num(meals.get(1), "id");
        dinner = num(meals.get(2), "id");
        Map<String, Object> oatsFood = foodsOf(meals.get(0)).get(0);
        oats = num(oatsFood, "id");
        breadForOats = num(list(oatsFood, "alternatives").get(0), "id");
        Map<String, Object> chickenFood = foodsOf(meals.get(1)).get(0);
        chicken = num(chickenFood, "id");
        hake = num(list(chickenFood, "alternatives").get(0), "id");
        turkey = num(list(chickenFood, "alternatives").get(1), "id");
    }

    private Map<String, Object> myLog(LocalDate date) {
        ResponseEntity<Map<String, Object>> r = get("/api/client/diet/log" + (date != null ? "?date=" + date : ""), client);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
        return r.getBody();
    }

    private List<Map<String, Object>> trainerLog(String query) {
        ResponseEntity<List<Map<String, Object>>> r = getList("/api/clients/" + clientId + "/diets/log" + query, trainer);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
        return r.getBody();
    }

    private ResponseEntity<Map<String, Object>> mark(LocalDate date, Long mealId, boolean done) {
        return put("/api/client/diet/log", Map.of("date", date.toString(), "mealId", mealId, "done", done), client);
    }

    private ResponseEntity<Map<String, Object>> swap(LocalDate date, Long foodId, Long alternativeId) {
        Map<String, Object> body = new HashMap<>();
        body.put("date", date.toString());
        body.put("foodId", foodId);
        body.put("alternativeId", alternativeId);
        return put("/api/client/diet/log", body, client);
    }

    private static Map<String, Object> ok(ResponseEntity<Map<String, Object>> r) {
        assertThat(r.getStatusCode()).as(String.valueOf(r.getBody())).isEqualTo(HttpStatus.OK);
        return r.getBody();
    }

    private HttpStatusCode status(HttpMethod method, String url, Object body, String token) {
        return rest.exchange(url, method, entity(body, token), String.class).getStatusCode();
    }

    /** Two days: "Entreno" (breakfast and lunch, with alternatives) and "Descanso" (dinner). */
    private static Map<String, Object> diet(String name) {
        Map<String, Object> oatsFood = food("Copos de avena", 60, 225, 8, 38, 4,
                alternative("Pan integral", 80, 198, 8, 33, 3));
        Map<String, Object> chickenFood = food("Pechuga de pollo", 150, 165, 34, 0, 3,
                alternative("Lomo de merluza", 250, 180, 38, 0, 2), alternative("Pavo", 150, 160, 33, 0, 2));
        return Map.of("name", name, "days", List.of(
                Map.of("name", "Entreno", "dayNumber", 1, "orderIndex", 0, "meals", List.of(
                        meal("Desayuno", "08:00", 0, oatsFood),
                        meal("Comida", "14:00", 1, chickenFood, food("Arroz basmati", 80, 282, 6.5, 62, 0.7)))),
                Map.of("name", "Descanso", "dayNumber", 2, "orderIndex", 1, "meals", List.of(
                        meal("Cena", "21:00", 0, food("Tortilla", 2, 180, 12, 1, 14))))));
    }

    @SafeVarargs
    private static Map<String, Object> meal(String name, String time, int order, Map<String, Object>... foods) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (int i = 0; i < foods.length; i++) {
            Map<String, Object> f = new HashMap<>(foods[i]);
            f.put("orderIndex", i);
            list.add(f);
        }
        return Map.of("name", name, "time", time, "orderIndex", order, "foods", list);
    }

    @SafeVarargs
    private static Map<String, Object> food(String name, double qty, double kcal, double p, double c, double f,
                                            Map<String, Object>... alternatives) {
        Map<String, Object> food = new HashMap<>(Map.of("foodName", name, "quantity", qty, "unit", "g", "calories", kcal,
                "proteinGrams", p, "carbsGrams", c, "fatGrams", f));
        List<Map<String, Object>> alts = new ArrayList<>();
        for (int i = 0; i < alternatives.length; i++) {
            Map<String, Object> a = new HashMap<>(alternatives[i]);
            a.put("orderIndex", i);
            alts.add(a);
        }
        food.put("alternatives", alts);
        return food;
    }

    private static Map<String, Object> alternative(String name, double qty, double kcal, double p, double c, double f) {
        return Map.of("alternativeName", name, "quantity", qty, "unit", "g", "calories", kcal,
                "proteinGrams", p, "carbsGrams", c, "fatGrams", f);
    }

    /** Every meal of the diet, day after day. */
    private static List<Map<String, Object>> mealsOf(Map<String, Object> diet) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> day : list(diet, "days")) {
            out.addAll(list(day, "meals"));
        }
        return out;
    }

    private static List<Map<String, Object>> foodsOf(Map<String, Object> meal) {
        return list(meal, "foods");
    }

    private static List<Map<String, Object>> meals(Map<String, Object> log) {
        return list(log, "meals");
    }

    private static List<Map<String, Object>> swaps(Map<String, Object> log) {
        return list(log, "swaps");
    }

    private static Long num(Map<String, Object> map, String key) {
        return ((Number) map.get(key)).longValue();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
