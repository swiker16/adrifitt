package com.adrifit.backend.reminder;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.notification.service.WebPushSender;
import com.adrifit.backend.reminder.service.ReminderService;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * The client organises the trainer's days by weekday ("los lunes espalda"), sets reminders for its meals
 * and supplements (push with "Posponer" and "Hecho"), and reads the supplementation the trainer gives it.
 */
@Import(WeekRemindersSupplementsIT.RecordingSenderConfig.class)
@SuppressWarnings("unchecked")
class WeekRemindersSupplementsIT extends AbstractIntegrationTest {

    private static final ZoneId MADRID = ZoneId.of("Europe/Madrid");
    private static final String PHONE = "https://fcm.googleapis.com/fcm/send/reminders-phone";
    static final List<String> SENT = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class RecordingSenderConfig {
        @Bean
        @Primary
        WebPushSender recordingSender() {
            return (endpoint, p256dh, auth, payload) -> {
                SENT.add(payload);
                return 201;
            };
        }
    }

    @Autowired
    private ReminderService reminders;

    private String trainer;
    private String client;
    private Long clientId;
    private Long workoutId;
    private LocalDate today;
    private int weekday;

    @BeforeEach
    void setUp() {
        SENT.clear();
        trainer = trainerToken();
        clientId = createClient(trainer, "rosa", "rosa@mail.com", "rosa12345");
        client = login("rosa", "rosa12345");
        workoutId = id(post("/api/workouts", workout("Torso / Pierna"), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        Long dietId = id(post("/api/trainer/diets", diet(), trainer));
        assertThat(post("/api/clients/" + clientId + "/diets/assign", Map.of("dietId", dietId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        today = LocalDate.now(MADRID);
        weekday = today.getDayOfWeek().getValue();
        Long userId = jdbc.queryForObject("SELECT user_id FROM clients WHERE id = ?", Long.class, clientId);
        jdbc.update("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, failure_count, created_at) "
                + "VALUES (?, ?, 'k', 'a', 0, CURRENT_TIMESTAMP)", userId, PHONE);
    }

    // ── Week ─────────────────────────────────────────────────────────────────

    @Test
    void theClientOrganisesItsWeek_andThePanelFollowsIt() {
        Map<String, Object> plan = get("/api/client/week-plan", client).getBody();
        Map<String, Object> routine = (Map<String, Object>) plan.get("workout");
        assertThat(routine).containsEntry("configured", false).containsEntry("planName", "Torso / Pierna");
        assertThat((List<Map<String, Object>>) routine.get("days")).extracting(d -> d.get("dayNumber") + " " + d.get("name"))
                .containsExactly("1 Espalda", "2 Pecho", "3 Pierna");
        assertThat((Map<String, Object>) plan.get("diet")).containsEntry("configured", false);

        // Today: Pierna (day 3); one day off; the rest Espalda / Pecho.
        int rest = weekday == 7 ? 6 : 7;
        List<Map<String, Object>> week = new ArrayList<>();
        for (int d = 1; d <= 7; d++) {
            Map<String, Object> e = new HashMap<>();
            e.put("weekday", d);
            Integer day = d == weekday ? Integer.valueOf(3) : d == rest ? null : Integer.valueOf(d % 2 == 0 ? 2 : 1);
            e.put("dayNumber", day);
            week.add(e);
        }
        ResponseEntity<Map<String, Object>> saved = put("/api/client/week-plan/rutina", Map.of("week", week), client);
        assertThat(saved.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> savedRoutine = (Map<String, Object>) saved.getBody().get("workout");
        assertThat(savedRoutine).containsEntry("configured", true);
        assertThat((List<Map<String, Object>>) savedRoutine.get("week")).filteredOn(e -> e.get("weekday").equals(rest))
                .first().satisfies(e -> assertThat(e.get("dayNumber")).isNull());

        // The panel: today's day first, the target is the training days of the week.
        Map<String, Object> dash = get("/api/dashboard/client", client).getBody();
        assertThat(dash.get("weeklyTarget")).isEqualTo(6);
        assertThat((List<Map<String, Object>>) dash.get("remainingDays")).first()
                .satisfies(d -> assertThat(d.get("dayName")).isEqualTo("Pierna"));
        // The trainer sees it in the file.
        Map<String, Object> forTrainer = (Map<String, Object>) get("/api/clients/" + clientId + "/week-plan", trainer).getBody().get("workout");
        assertThat(forTrainer).containsEntry("configured", true);

        // Diet: today the "Descanso" day, the rest "Entreno"; every weekday needs a day.
        List<Map<String, Object>> dietWeek = new ArrayList<>();
        for (int d = 1; d <= 7; d++) {
            dietWeek.add(Map.of("weekday", d, "dayNumber", d == weekday ? 2 : 1));
        }
        assertThat(put("/api/client/week-plan/dieta", Map.of("week", dietWeek), client).getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> dietToday = (Map<String, Object>) get("/api/dashboard/client", client).getBody().get("dietToday");
        assertThat(dietToday).containsEntry("dayName", "Descanso");

        // Wrong weeks.
        assertThat(message(put("/api/client/week-plan/rutina", Map.of("week", List.of(Map.of("weekday", 1, "dayNumber", 9))), client)))
                .contains("ya no está en tu rutina");
        List<Map<String, Object>> gap = new ArrayList<>(dietWeek.subList(0, 6));
        assertThat(message(put("/api/client/week-plan/dieta", Map.of("week", gap), client))).contains("cada día de la semana");
        assertThat(message(put("/api/client/week-plan/rutina",
                Map.of("week", List.of(Map.of("weekday", 1, "dayNumber", 1), Map.of("weekday", 1, "dayNumber", 2))), client)))
                .contains("solo puede aparecer una vez");
        assertThat(put("/api/client/week-plan/rutina", Map.of("week", week), trainer).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);

        // Another routine: back to rotating its days.
        Long other = id(post("/api/workouts", workout("Full body"), trainer));
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", other), trainer);
        assertThat((Map<String, Object>) get("/api/client/week-plan", client).getBody().get("workout"))
                .containsEntry("configured", false).containsEntry("planName", "Full body");
        // An empty week also goes back to rotation.
        assertThat((Map<String, Object>) put("/api/client/week-plan/dieta", Map.of("week", List.of()), client).getBody().get("diet"))
                .containsEntry("configured", false);
    }

    // ── Supplements ──────────────────────────────────────────────────────────

    @Test
    void theTrainerWritesTheSupplementation_theClientReadsIt() {
        ResponseEntity<Map<String, Object>> created = post("/api/clients/" + clientId + "/supplements",
                Map.of("name", "Creatina", "dose", "5 g", "timing", "Con el desayuno", "suggestedTime", "09:00"), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long id = id(created);
        post("/api/clients/" + clientId + "/supplements", Map.of("name", "Omega 3", "dose", "2 cápsulas"), trainer);

        assertThat(getList("/api/client/supplements", client).getBody()).extracting(s -> s.get("name"))
                .containsExactly("Creatina", "Omega 3");
        assertThat(waitForPush("Nueva suplementación")).contains("Creatina · 5 g · Con el desayuno", "/client/supplements");

        assertThat(put("/api/clients/" + clientId + "/supplements/" + id,
                Map.of("name", "Creatina monohidrato", "dose", "3 g"), trainer).getBody()).containsEntry("dose", "3 g");
        assertThat(message(post("/api/clients/" + clientId + "/supplements", Map.of("name", "X", "suggestedTime", "25:00"), trainer)))
                .contains("Hora no válida");
        assertThat(post("/api/clients/" + clientId + "/supplements", Map.of("name", "X"), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);

        // The description of the supplementation as a whole: the trainer writes it, the client reads it.
        assertThat(get("/api/client/supplements/notes", client).getBody()).containsEntry("notes", null);
        Map<String, Object> notes = put("/api/clients/" + clientId + "/supplements/notes",
                Map.of("notes", "  Tómalo todo con agua. Si la creatina te sienta mal, avísame.  "), trainer).getBody();
        assertThat(notes).containsEntry("notes", "Tómalo todo con agua. Si la creatina te sienta mal, avísame.");
        assertThat(get("/api/client/supplements/notes", client).getBody())
                .containsEntry("notes", "Tómalo todo con agua. Si la creatina te sienta mal, avísame.");
        assertThat(waitForPush("Indicaciones de suplementación")).contains("Tómalo todo con agua");
        assertThat(put("/api/clients/" + clientId + "/supplements/notes", Map.of("notes", "X"), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(message(put("/api/clients/" + clientId + "/supplements/notes", Map.of("notes", "x".repeat(2001)), trainer)))
                .contains("demasiado larga");
        assertThat(put("/api/clients/" + clientId + "/supplements/notes", Map.of("notes", " "), trainer).getBody())
                .containsEntry("notes", null);
        assertThat(count("SELECT COUNT(*) FROM client_supplement_notes WHERE client_id = ?", clientId)).isZero();

        assertThat(delete("/api/clients/" + clientId + "/supplements/" + id, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(getList("/api/clients/" + clientId + "/supplements", trainer).getBody()).extracting(s -> s.get("name"))
                .containsExactly("Omega 3");
    }

    // ── Reminders ────────────────────────────────────────────────────────────

    @Test
    void aMealReminder_ringsAtItsHour_canBeSnoozed_andHechoMarksTheMeal() {
        // At the current hour: the buttons only work for a while after the real sending time.
        LocalTime hour = LocalTime.now(MADRID).truncatedTo(java.time.temporal.ChronoUnit.MINUTES);
        hour = hour.isBefore(LocalTime.of(0, 1)) ? LocalTime.of(0, 1) : hour.isAfter(LocalTime.of(23, 58)) ? LocalTime.of(23, 58) : hour;
        String time = hour.toString();
        Long id = id(post("/api/client/reminders", Map.of("kind", "MEAL", "title", "Desayuno", "time", time,
                "weekdays", List.of(weekday), "mealName", "Desayuno"), client));
        backdate(id);

        assertThat(reminders.tick(at(hour.minusSeconds(30).toString()))).isZero();
        assertThat(reminders.tick(at(hour.plusSeconds(20).toString()))).isEqualTo(1);
        assertThat(reminders.tick(at(hour.plusSeconds(60).toString()))).isZero();   // once per day
        String first = SENT.get(SENT.size() - 1);
        assertThat(first).contains("Desayuno · " + time, "Posponer 15 min", "Hecho", "sendRequest", "/client/diet");

        // "Posponer": again 15 minutes later.
        assertThat(rest.getForEntity("/api/public/reminders/" + token(first) + "/snooze", String.class).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        Instant snoozedUntil = jdbc.queryForObject("SELECT due_at FROM reminder_deliveries WHERE reminder_id = ?", java.sql.Timestamp.class, id)
                .toInstant();
        assertThat(reminders.tick(snoozedUntil.minusSeconds(60))).isZero();
        assertThat(reminders.tick(snoozedUntil)).isEqualTo(1);
        String second = SENT.get(SENT.size() - 1);
        assertThat(second).contains("Lo pospusiste");

        // The first notification's buttons no longer work; "Hecho" on the new one marks the breakfast.
        rest.getForEntity("/api/public/reminders/" + token(first) + "/done", String.class);
        assertThat(count("SELECT COUNT(*) FROM diet_meal_logs WHERE client_id = ?", clientId)).isZero();
        assertThat(rest.getForEntity("/api/public/reminders/" + token(second) + "/done", String.class).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(jdbc.queryForObject("SELECT meal_name FROM diet_meal_logs WHERE client_id = ? AND log_date = ?", String.class,
                clientId, java.sql.Date.valueOf(today))).isEqualTo("Desayuno");
        assertThat(reminders.tick(snoozedUntil.plusSeconds(15 * 60))).isZero();

        // A made-up token does nothing (and says nothing).
        assertThat(rest.getForEntity("/api/public/reminders/" + "x".repeat(43) + "/snooze", String.class).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
    }

    @Test
    void reminders_onlyOnTheirDays_forSupplementsToo_andTheirOwnerOnly() {
        Long supplement = id(post("/api/clients/" + clientId + "/supplements", Map.of("name", "Creatina", "dose", "5 g"), trainer));
        int otherDay = weekday == 1 ? 2 : 1;
        Long notToday = id(post("/api/client/reminders", Map.of("kind", "OTHER", "title", "Pesarme", "time", "08:00",
                "weekdays", List.of(otherDay)), client));
        Long pill = id(post("/api/client/reminders", Map.of("kind", "SUPPLEMENT", "title", "Creatina", "time", "08:00",
                "weekdays", List.of(1, 2, 3, 4, 5, 6, 7), "supplementId", supplement), client));
        backdate(notToday);
        backdate(pill);
        SENT.clear();

        assertThat(reminders.tick(at("08:03:00"))).isEqualTo(1);   // late but within the catch-up minutes
        assertThat(SENT).hasSize(1).first().asString().contains("Toca tu suplemento: Creatina · 5 g", "/client/supplements");
        // Far too late (the server was off): never sent.
        Long late = id(post("/api/client/reminders", Map.of("kind", "OTHER", "title", "Agua", "time", "06:00",
                "weekdays", List.of(weekday)), client));
        backdate(late);
        assertThat(reminders.tick(at("07:00:00"))).isZero();

        // Paused: nothing.
        put("/api/client/reminders/" + pill, Map.of("kind", "SUPPLEMENT", "title", "Creatina", "time", "10:00",
                "weekdays", List.of(weekday), "supplementId", supplement, "enabled", false), client);
        assertThat(reminders.tick(at("10:00:10"))).isZero();

        assertThat(getList("/api/client/reminders", client).getBody()).extracting(r -> r.get("title"))
                .containsExactly("Agua", "Pesarme", "Creatina");
        assertThat(message(post("/api/client/reminders", Map.of("kind", "SUPPLEMENT", "title", "X", "time", "08:00",
                "weekdays", List.of(1)), client))).contains("Elige el suplemento");
        assertThat(message(post("/api/client/reminders", Map.of("kind", "OTHER", "title", "X", "time", "08:00",
                "weekdays", List.of()), client))).contains("al menos un día");
        assertThat(get("/api/client/reminders", trainer).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);

        // Removing the supplement removes its reminder.
        delete("/api/clients/" + clientId + "/supplements/" + supplement, trainer);
        assertThat(getList("/api/client/reminders", client).getBody()).extracting(r -> r.get("title"))
                .containsExactly("Agua", "Pesarme");
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private Instant at(String time) {
        return today.atTime(LocalTime.parse(time)).atZone(MADRID).toInstant();
    }

    /** Created yesterday: today's hour counts (one created after its hour starts the next day). */
    private void backdate(Long reminderId) {
        jdbc.update("UPDATE client_reminders SET created_at = ? WHERE id = ?",
                java.sql.Timestamp.from(Instant.now().minusSeconds(86_400 * 2)), reminderId);
    }

    private static String token(String payload) {
        Matcher m = Pattern.compile("/api/public/reminders/([A-Za-z0-9_-]+)/snooze").matcher(payload);
        if (!m.find()) {
            m = Pattern.compile("/api/public/reminders/([A-Za-z0-9_-]+)/done").matcher(payload);
            assertThat(m.find()).isTrue();
        }
        return m.group(1);
    }

    private String waitForPush(String text) {
        for (int i = 0; i < 50; i++) {
            for (String p : SENT) {
                if (p.contains(text)) {
                    return p;
                }
            }
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        throw new AssertionError("No push with: " + text + " in " + SENT);
    }

    private static String message(ResponseEntity<Map<String, Object>> response) {
        assertThat(response.getStatusCode().is4xxClientError()).as(String.valueOf(response.getBody())).isTrue();
        return String.valueOf(response.getBody());
    }

    private static Map<String, Object> workout(String name) {
        return Map.of("name", name, "exercises", List.of(
                exercise("Remo", 0, 1, "Espalda"), exercise("Press banca", 1, 2, "Pecho"), exercise("Sentadilla", 2, 3, "Pierna")));
    }

    private static Map<String, Object> exercise(String name, int order, int day, String dayName) {
        return Map.of("exerciseName", name, "orderIndex", order, "dayNumber", day, "dayName", dayName, "sets", 3, "reps", 10);
    }

    private static Map<String, Object> diet() {
        Map<String, Object> food = Map.of("foodName", "Avena", "quantity", 60, "unit", "g", "calories", 225,
                "proteinGrams", 8, "carbsGrams", 38, "fatGrams", 4, "orderIndex", 0, "alternatives", List.of());
        return Map.of("name", "Definición", "days", List.of(
                Map.of("name", "Entreno", "dayNumber", 1, "orderIndex", 0, "meals", List.of(
                        Map.of("name", "Desayuno", "time", "09:00", "orderIndex", 0, "foods", List.of(food)))),
                Map.of("name", "Descanso", "dayNumber", 2, "orderIndex", 1, "meals", List.of(
                        Map.of("name", "Desayuno", "time", "10:00", "orderIndex", 0, "foods", List.of(food))))));
    }
}
