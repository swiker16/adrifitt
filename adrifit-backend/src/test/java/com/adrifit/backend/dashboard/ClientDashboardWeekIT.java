package com.adrifit.backend.dashboard;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.sql.Date;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Client panel: the week (Monday to Sunday) with the days trained, the target of the active routine and
 * the days of it still to do, and today's day of the diet with its totals.
 */
class ClientDashboardWeekIT extends AbstractIntegrationTest {

    /** The server's clock zone (ClockConfig). */
    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");

    @Test
    void week_daysTrained_targetAndDaysLeft_dueOneFirst() {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "marta", "marta@mail.com", "marta12345");
        String client = login("marta", "marta12345");
        Long otherId = createClient(trainer, "nuria", "nuria@mail.com", "nuria12345");
        Long workoutId = id(post("/api/workouts", workout(null), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);

        LocalDate today = LocalDate.now(MADRID);
        LocalDate monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        // Today: day 2 of the routine, through the API.
        assertThat(post("/api/workout-logs/me", logDay(client, 2, today), client).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        // Monday: day 1 of another (older) routine: the day counts as trained but doesn't close this routine's day 1.
        insertLog(clientId, null, 1, monday);
        // Last week: day 1 of this routine, not this week.
        insertLog(clientId, workoutId, 1, monday.minusDays(3));
        // Another client's session this week.
        insertLog(otherId, workoutId, 3, monday);

        Map<String, Object> dash = get("/api/dashboard/client", client).getBody();

        List<Map<String, Object>> week = list(dash, "weekDays");
        assertThat(week).extracting(d -> d.get("date"))
                .containsExactly(days(monday).toArray());
        assertThat(week).filteredOn(d -> Boolean.TRUE.equals(d.get("trained"))).extracting(d -> d.get("date"))
                .containsExactlyInAnyOrderElementsOf(List.of(monday.toString(), today.toString()).stream().distinct().toList());
        assertThat(((Number) dash.get("workoutLogsThisWeek")).intValue()).isEqualTo(2);
        assertThat(dash.get("weeklyTarget")).isEqualTo(3);
        // Day 2 is done; the due one is the day after the last logged (3), then back to 1.
        assertThat(list(dash, "remainingDays")).extracting(d -> d.get("dayNumber") + " " + d.get("dayName"))
                .containsExactly("3 Torso B", "1 Torso A");

        // With days per week, that is the target.
        assertThat(put("/api/workouts/" + workoutId, workout(4), trainer).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(get("/api/dashboard/client", client).getBody().get("weeklyTarget")).isEqualTo(4);
    }

    @Test
    void withoutRoutineOrDiet_noTargetNoDaysLeftNoDiet() {
        String trainer = trainerToken();
        createClient(trainer, "olga", "olga@mail.com", "olga12345");

        Map<String, Object> dash = get("/api/dashboard/client", login("olga", "olga12345")).getBody();

        assertThat(list(dash, "weekDays")).hasSize(7).allSatisfy(d -> assertThat(d.get("trained")).isEqualTo(false));
        assertThat(dash.get("weeklyTarget")).isNull();
        assertThat(list(dash, "remainingDays")).isEmpty();
        assertThat(dash.get("dietToday")).isNull();
    }

    @Test
    void dietToday_followsTheDaysFromTheStartDate() {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "pilar", "pilar@mail.com", "pilar12345");
        String client = login("pilar", "pilar12345");
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Tres días", "days", List.of(
                day("Día A", 1, 0, meal("Desayuno", food("Avena", 225, 8, 38, 4), food("Claras", 104, 22, 1, 0)),
                        meal("Comida", food("Pollo", 165, 34, 0, 3))),
                day("Día B", 2, 1, meal("Comida", food("Arroz con ternera", 500, 40, 50, 10))),
                day("Día C", 3, 2, meal("Libre", Map.of("foodName", "Lo que quieras", "orderIndex", 0))))), trainer));
        assertThat(post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        LocalDate today = LocalDate.now(MADRID);

        // Started 4 days ago: A, B, C, A… today is B.
        setStart(clientId, today.minusDays(4));
        Map<String, Object> b = dietToday(client);
        assertThat(b).containsEntry("dayNumber", 2).containsEntry("dayName", "Día B").containsEntry("dayCount", 3)
                .containsEntry("mealCount", 1);
        assertThat(number(b, "calories")).isEqualTo(500);
        assertThat(number(b, "protein")).isEqualTo(40);
        assertThat(number(b, "carbs")).isEqualTo(50);
        assertThat(number(b, "fat")).isEqualTo(10);

        // A day whose foods have no macros.
        setStart(clientId, today.minusDays(2));
        Map<String, Object> c = dietToday(client);
        assertThat(c).containsEntry("dayName", "Día C").containsEntry("mealCount", 1).containsEntry("calories", null);

        // Not started yet: the first day; two meals, three foods added up.
        setStart(clientId, today.plusDays(3));
        Map<String, Object> a = dietToday(client);
        assertThat(a).containsEntry("dayName", "Día A").containsEntry("mealCount", 2);
        assertThat(number(a, "calories")).isEqualTo(494);
        assertThat(number(a, "protein")).isEqualTo(64);
        assertThat(number(a, "carbs")).isEqualTo(39);
        assertThat(number(a, "fat")).isEqualTo(7);
    }

    @Test
    void testSpaceClient_seesHisOwnWeek() {
        String testTrainer = "trainer-pruebas";
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", testTrainer) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    testTrainer, "pruebas@adrifit.com", passwordEncoder.encode("pruebas-123"));
        }
        String test = login(testTrainer, "pruebas-123");
        Long clientId = createClient(test, "prueba3", "prueba3@mail.com", "secret123");
        String client = login("prueba3", "secret123");
        Long workoutId = id(post("/api/workouts", workout(null), test));
        assertThat(post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), test).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        LocalDate today = LocalDate.now(MADRID);
        assertThat(post("/api/workout-logs/me", logDay(client, 1, today), client).getStatusCode()).isEqualTo(HttpStatus.CREATED);

        Map<String, Object> dash = get("/api/dashboard/client", client).getBody();

        assertThat(list(dash, "weekDays")).filteredOn(d -> Boolean.TRUE.equals(d.get("trained")))
                .extracting(d -> d.get("date")).containsExactly(today.toString());
        assertThat(dash.get("weeklyTarget")).isEqualTo(3);
        assertThat(list(dash, "remainingDays")).extracting(d -> d.get("dayNumber")).containsExactly(2, 3);
    }

    @Test
    void trainingWeek_restToday_saysSoAndWhenTheNextDayIs() {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "rocio", "rocio@mail.com", "rocio12345");
        String client = login("rocio", "rocio12345");
        Long workoutId = id(post("/api/workouts", workout(null), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        LocalDate today = LocalDate.now(MADRID);
        int wd = today.getDayOfWeek().getValue();
        // Today rest, tomorrow (or Monday, on Sundays: past this week) Torso A.
        List<Map<String, Object>> week = new ArrayList<>();
        for (int d = 1; d <= 7; d++) {
            Map<String, Object> e = new HashMap<>();
            e.put("weekday", d);
            e.put("dayNumber", d == wd ? null : d == (wd % 7) + 1 ? 1 : null);
            week.add(e);
        }
        assertThat(put("/api/client/week-plan/rutina", Map.of("week", week), client).getStatusCode()).isEqualTo(HttpStatus.OK);

        Map<String, Object> dash = get("/api/dashboard/client", client).getBody();

        assertThat(dash.get("restToday")).isEqualTo(true);
        if (wd < 7) {
            assertThat(list(dash, "remainingDays")).extracting(d -> d.get("dayName")).containsExactly("Torso A");
            assertThat(dash.get("nextTrainingOn")).isEqualTo(today.plusDays(1).toString());
        } else {
            assertThat(list(dash, "remainingDays")).isEmpty();
            assertThat(dash.get("nextTrainingOn")).isNull();
        }

        // Training today in the week: not a rest day.
        week.forEach(e -> e.put("dayNumber", e.get("weekday").equals(wd) ? 2 : null));
        assertThat(put("/api/client/week-plan/rutina", Map.of("week", week), client).getStatusCode()).isEqualTo(HttpStatus.OK);
        dash = get("/api/dashboard/client", client).getBody();
        assertThat(dash.get("restToday")).isEqualTo(false);
        assertThat(dash.get("nextTrainingOn")).isEqualTo(today.toString());
    }

    @Test
    void withoutTrainingWeek_aRestDayOfTheDiet_isARestDay() {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "sara", "sara@mail.com", "sara12345");
        String client = login("sara", "sara12345");
        Long workoutId = id(post("/api/workouts", workout(null), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        Long dietId = id(post("/api/trainer/diets", Map.of("name", "Entreno / descanso", "days", List.of(
                day("Día entreno", 1, 0, meal("Comida", food("Arroz", 350, 7, 77, 1))),
                day("Dia descanso", 2, 1, meal("Comida", food("Pollo", 165, 34, 0, 3))))), trainer));
        post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer);
        LocalDate today = LocalDate.now(MADRID);

        // Today is "Dia descanso" of the diet.
        setStart(clientId, today.minusDays(1));
        Map<String, Object> dash = get("/api/dashboard/client", client).getBody();
        assertThat(dash.get("restToday")).isEqualTo(true);
        assertThat(dash.get("nextTrainingOn")).isNull();
        assertThat(list(dash, "remainingDays")).extracting(d -> d.get("dayName")).first().isEqualTo("Torso A");

        // Today is "Día entreno": not a rest day.
        setStart(clientId, today);
        assertThat(get("/api/dashboard/client", client).getBody().get("restToday")).isEqualTo(false);

        // Trained today anyway: no longer a rest day.
        setStart(clientId, today.minusDays(1));
        assertThat(post("/api/workout-logs/me", logDay(client, 1, today), client).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(get("/api/dashboard/client", client).getBody().get("restToday")).isEqualTo(false);
    }

    @Test
    void restDayNames() {
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("Dia descanso")).isTrue();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("Días OFF · descanso")).isTrue();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("Off")).isTrue();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("DÍA DE DESCANSO")).isTrue();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("Día entreno")).isFalse();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName("Coffee day")).isFalse();
        assertThat(com.adrifit.backend.dashboard.service.DashboardService.isRestDayName(null)).isFalse();
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private Map<String, Object> dietToday(String client) {
        ResponseEntity<Map<String, Object>> dash = get("/api/dashboard/client", client);
        assertThat(dash.getStatusCode()).isEqualTo(HttpStatus.OK);
        @SuppressWarnings("unchecked")
        Map<String, Object> today = (Map<String, Object>) dash.getBody().get("dietToday");
        assertThat(today).isNotNull();
        return today;
    }

    private void setStart(Long clientId, LocalDate start) {
        jdbc.update("UPDATE client_diets SET start_date = ? WHERE client_id = ? AND active = TRUE", Date.valueOf(start), clientId);
    }

    private void insertLog(Long clientId, Long workoutId, int dayNumber, LocalDate date) {
        jdbc.update("INSERT INTO workout_logs (client_id, workout_id, workout_name, day_number, day_name, performed_on, created_at) "
                + "VALUES (?, ?, 'Rutina', ?, 'Día', ?, CURRENT_TIMESTAMP)", clientId, workoutId, dayNumber, Date.valueOf(date));
    }

    /** Every set of a day of the routine, done. */
    private Map<String, Object> logDay(String client, int dayNumber, LocalDate date) {
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=" + dayNumber, client).getBody();
        List<Map<String, Object>> sets = new ArrayList<>();
        for (Map<String, Object> ex : list(template, "exercises")) {
            for (int s = 1; s <= ((Number) ex.get("sets")).intValue(); s++) {
                sets.add(Map.of("exerciseId", ex.get("exerciseId"), "setNumber", s, "weightKg", 40, "reps", 10, "rir", 2));
            }
        }
        return Map.of("performedOn", date.toString(), "dayNumber", dayNumber, "sets", sets);
    }

    /** Three days (Torso A, Pierna A, Torso B), with or without days per week. */
    private static Map<String, Object> workout(Integer daysPerWeek) {
        Map<String, Object> w = new HashMap<>();
        w.put("name", "Torso / Pierna");
        w.put("daysPerWeek", daysPerWeek);
        w.put("exercises", List.of(
                exercise("Press banca", 0, 1, "Torso A"), exercise("Remo", 1, 1, "Torso A"),
                exercise("Sentadilla", 2, 2, "Pierna A"),
                exercise("Press inclinado", 3, 3, "Torso B")));
        return w;
    }

    private static Map<String, Object> exercise(String name, int order, int day, String dayName) {
        return Map.of("exerciseName", name, "orderIndex", order, "dayNumber", day, "dayName", dayName, "sets", 2, "reps", 10);
    }

    @SafeVarargs
    private static Map<String, Object> day(String name, int number, int order, Map<String, Object>... meals) {
        return Map.of("name", name, "dayNumber", number, "orderIndex", order, "meals", List.of(meals));
    }

    @SafeVarargs
    private static Map<String, Object> meal(String name, Map<String, Object>... foods) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (int i = 0; i < foods.length; i++) {
            Map<String, Object> f = new HashMap<>(foods[i]);
            f.put("orderIndex", i);
            list.add(f);
        }
        return Map.of("name", name, "orderIndex", 0, "foods", list);
    }

    private static Map<String, Object> food(String name, int kcal, int protein, int carbs, int fat) {
        return Map.of("foodName", name, "quantity", 100, "unit", "g", "calories", kcal,
                "proteinGrams", protein, "carbsGrams", carbs, "fatGrams", fat);
    }

    private static List<String> days(LocalDate monday) {
        List<String> out = new ArrayList<>();
        for (int i = 0; i < 7; i++) {
            out.add(monday.plusDays(i).toString());
        }
        return out;
    }

    private static double number(Map<String, Object> map, String key) {
        return ((Number) map.get(key)).doubleValue();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
