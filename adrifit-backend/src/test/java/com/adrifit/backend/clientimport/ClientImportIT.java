package com.adrifit.backend.clientimport;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.text.Normalizer;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/**
 * Clientes › Importar: the template, the preview (nothing saved), the import (clients with plan,
 * routine, diet, supplements and questionnaire, no email, no charge) and the «Enviar» of the
 * activation links.
 */
@SuppressWarnings("unchecked")
class ClientImportIT extends AbstractIntegrationTest {

    @Test
    void template_hasEverySheet_withTheTrainersPlans() throws Exception {
        ResponseEntity<byte[]> response = rest.exchange("/api/trainer/import/template", HttpMethod.GET, auth(trainerToken()), byte[].class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getHeaders().getContentDisposition().getFilename()).isEqualTo("plantilla-importacion-adrifitt.xlsx");
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(response.getBody()))) {
            assertThat(wb.getSheet("Instrucciones")).isNotNull();
            assertThat(wb.getSheet("Clientes").getRow(0).getCell(0).getStringCellValue()).isEqualTo("Email *");
            assertThat(wb.getSheet("Rutinas")).isNotNull();
            assertThat(wb.getSheet("Dietas")).isNotNull();
            assertThat(wb.getSheet("Suplementos")).isNotNull();
            assertThat(wb.getSheet("Cuestionarios")).isNotNull();
            Sheet lists = wb.getSheet("Listas");
            List<String> values = new java.util.ArrayList<>();
            lists.forEach(r -> r.forEach(c -> values.add(c.getStringCellValue())));
            assertThat(values).contains("Básica", "Premium", "Cuestionario inicial");
        }
        // The template as downloaded (only the grey example rows) has nothing to import.
        Map<String, Object> preview = preview(response.getBody(), trainerToken()).getBody();
        assertThat(preview.get("canImport")).isEqualTo(false);
        assertThat(messages(preview, "errors")).anyMatch(m -> m.contains("no tiene nada que importar"));
        assertThat(messages(preview, "warnings")).anyMatch(m -> m.contains("filas de ejemplo"));
    }

    @Test
    void preview_savesNothing_thenImport_createsEverything_withoutEmailsOrCharges() throws Exception {
        String trainer = trainerToken();
        byte[] file = fullFile();

        ResponseEntity<Map<String, Object>> previewResponse = preview(file, trainer);
        assertThat(previewResponse.getStatusCode()).isEqualTo(HttpStatus.OK);
        Map<String, Object> preview = previewResponse.getBody();
        assertThat(messages(preview, "errors")).isEmpty();
        assertThat(preview.get("canImport")).isEqualTo(true);
        assertThat((Map<String, Object>) preview.get("totals")).containsEntry("clients", 2).containsEntry("routines", 1)
                .containsEntry("diets", 1).containsEntry("supplements", 2).containsEntry("questionnaires", 1);
        List<Map<String, Object>> clients = (List<Map<String, Object>>) preview.get("clients");
        assertThat(clients.get(0)).containsEntry("name", "Ana Pérez Gil").containsEntry("email", "ana@mail.com")
                .containsEntry("plan", "Premium").containsEntry("routine", "Torso pierna Ana").containsEntry("diet", "Definición Ana")
                .containsEntry("questionnaireToSend", "Cuestionario inicial").containsEntry("sex", "MUJER")
                .containsEntry("birthDate", "1992-05-14");
        List<Map<String, Object>> routines = (List<Map<String, Object>>) preview.get("routines");
        List<Map<String, Object>> days = (List<Map<String, Object>>) routines.get(0).get("days");
        assertThat(days).extracting(d -> d.get("name")).containsExactly("Torso", "Pierna");
        Map<String, Object> bench = ((List<Map<String, Object>>) days.get(0).get("exercises")).get(0);
        assertThat(bench).containsEntry("name", "Press banca");
        // Old names in the Excel (Calentamiento, Normal) are read with the current ones.
        assertThat((List<String>) bench.get("sets")).hasSize(2)
                .anyMatch(s -> s.startsWith("Aproximaciones")).anyMatch(s -> s.startsWith("Serie lineal"));
        assertThat(routines.get(0).get("clients")).isEqualTo(List.of("Ana Pérez Gil"));
        Map<String, Object> diet = ((List<Map<String, Object>>) preview.get("diets")).get(0);
        Map<String, Object> lunch = ((List<Map<String, Object>>) ((List<Map<String, Object>>) diet.get("days")).get(0).get("meals")).get(1);
        Map<String, Object> rice = ((List<Map<String, Object>>) lunch.get("foods")).get(1);
        assertThat(rice).containsEntry("name", "Arroz blanco");
        assertThat((List<String>) rice.get("alternatives")).containsExactly("Patata (300 g)");
        // Nothing saved by the preview.
        assertThat(count("SELECT COUNT(*) FROM clients")).isZero();
        assertThat(count("SELECT COUNT(*) FROM workouts")).isZero();

        ResponseEntity<Map<String, Object>> imported = upload("/api/trainer/import", file, trainer);
        assertThat(imported.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(imported.getBody()).containsEntry("clients", 2).containsEntry("routines", 1).containsEntry("diets", 1)
                .containsEntry("supplements", 2).containsEntry("questionnaires", 1).containsEntry("invitesPending", 2);

        Long ana = jdbc.queryForObject("SELECT c.id FROM clients c JOIN users u ON u.id = c.user_id WHERE u.email = 'ana@mail.com'", Long.class);
        assertThat(jdbc.queryForMap("SELECT first_name, last_name, phone, sex, invite_pending, invite_questionnaire, target_weight_kg FROM clients WHERE id = ?", ana))
                .containsEntry("FIRST_NAME", "Ana").containsEntry("LAST_NAME", "Pérez Gil").containsEntry("SEX", "MUJER")
                .containsEntry("INVITE_PENDING", true).containsEntry("INVITE_QUESTIONNAIRE", "BASICO");
        assertThat(count("SELECT COUNT(*) FROM clients WHERE imported_at IS NOT NULL")).isEqualTo(2);
        // Plan without a charge: the first one on the date of the file.
        assertThat(jdbc.queryForObject("SELECT renewal_date FROM subscriptions WHERE client_id = ? AND active = TRUE", java.sql.Date.class, ana)
                .toLocalDate()).isEqualTo(java.time.LocalDate.now().plusMonths(2).withDayOfMonth(1));
        assertThat(count("SELECT COUNT(*) FROM payments")).isZero();
        // Routine and diet in the library and assigned.
        assertThat(count("SELECT COUNT(*) FROM workouts WHERE name = 'Torso pierna Ana'")).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM workout_exercises")).isEqualTo(4);
        assertThat(count("SELECT COUNT(*) FROM client_workouts WHERE client_id = ? AND active = TRUE", ana)).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM client_diets WHERE client_id = ? AND active = TRUE", ana)).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM diet_alternatives")).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM client_supplements WHERE client_id = ?", ana)).isEqualTo(2);
        // The routine is the client's own (blocks as in the editor).
        Map<String, Object> workout = get("/api/workouts/" + jdbc.queryForObject("SELECT id FROM workouts", Long.class), trainer).getBody();
        assertThat(workout).containsEntry("daysPerWeek", 2).containsEntry("level", "INTERMEDIATE");
        // The questionnaire answers in her file.
        Map<String, Object> questionnaire = get("/api/clients/" + ana + "/questionnaire", trainer).getBody();
        assertThat(questionnaire.get("title")).isEqualTo("Cuestionario importado");
        assertThat(questionnaire.toString()).contains("¿Lesiones?", "Rodilla izquierda");
        // No email to anyone yet.
        assertThat(sentEmails.recent()).isEmpty();

        // «Enviar»: the pending ones are listed, then everyone gets the activation link.
        Map<String, Object> invites = get("/api/trainer/import/invites", trainer).getBody();
        assertThat(invites).containsEntry("pending", 2);
        assertThat(get("/api/trainer/import/invites/pending-count", trainer).getBody()).containsEntry("pending", 2);
        ResponseEntity<Map<String, Object>> sent = post("/api/trainer/import/invites/send",
                Map.of("message", "¡Ya tenemos app nueva!"), trainer);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(sent.getBody()).containsEntry("sent", 2);
        assertThat((List<?>) sent.getBody().get("failed")).isEmpty();
        assertThat(sentEmails.recent()).extracting(e -> e.to()).contains("ana@mail.com", "bruno@mail.com");
        assertThat(sentEmails.recent()).filteredOn(e -> e.to().equals("ana@mail.com")).hasSize(2);   // activation + questionnaire
        assertThat(sentEmails.recent()).filteredOn(e -> e.to().equals("bruno@mail.com")).hasSize(1);
        assertThat(get("/api/trainer/import/invites/pending-count", trainer).getBody()).containsEntry("pending", 0);
        String activation = sentEmails.recent().stream().filter(e -> e.to().equals("bruno@mail.com")).findFirst().orElseThrow().htmlBody();
        assertThat(activation).contains("Ya tenemos app nueva!", "ha pasado tu seguimiento a");

        // Bruno activates his account; the list shows it.
        Matcher m = Pattern.compile("/activar/([A-Za-z0-9_-]+)").matcher(activation);
        assertThat(m.find()).isTrue();
        assertThat(rest.postForEntity("/api/public/activation/" + m.group(1), Map.of("password", "nueva-clave-1"), Map.class)
                .getStatusCode()).isEqualTo(HttpStatus.OK);
        List<Map<String, Object>> list = (List<Map<String, Object>>) get("/api/trainer/import/invites", trainer).getBody().get("clients");
        assertThat(list).extracting(i -> i.get("email") + "=" + i.get("status")).containsExactlyInAnyOrder("ana@mail.com=SENT", "bruno@mail.com=ACTIVE");

        // The same file again: everyone is already in the app, so nothing is duplicated (not even the routine or diet).
        Map<String, Object> again = preview(file, trainer).getBody();
        assertThat(again.get("canImport")).isEqualTo(false);
        assertThat((Map<String, Object>) again.get("totals")).containsEntry("clients", 0).containsEntry("skippedClients", 2)
                .containsEntry("routines", 0).containsEntry("diets", 0);

        // Nothing left to send to everyone; a named client still waiting gets a new link.
        assertThat(post("/api/trainer/import/invites/send", Map.of(), trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        sentEmails.clear();
        assertThat(post("/api/trainer/import/invites/send", Map.of("clientIds", List.of(ana)), trainer).getBody()).containsEntry("sent", 1);
        assertThat(sentEmails.recent()).hasSize(1);   // the questionnaire went out the first time only
    }

    @Test
    void errors_areShownRowByRow_andBlockTheImport() throws Exception {
        String trainer = trainerToken();
        byte[] file = file(Map.of(
                "Clientes", List.of(
                        client("no-es-un-email", "Ana", "Pérez", "Premium", "R1", ""),
                        client("bruno@mail.com", "", "Gil", "Oro", "", ""),
                        client("carla@mail.com", "Carla", "Ruiz", "Básica", "NOEXISTE", "")),
                "Rutinas", List.of(
                        routineRow("R1", "Rutina", "1", "Torso", "Press militar", "Rest-pause", "1", "", "", "", ""),
                        routineRow("R1", "", "9", "Torso", "Remo", "", "3", "abc", "", "", ""))));

        Map<String, Object> preview = preview(file, trainer).getBody();
        assertThat(preview.get("canImport")).isEqualTo(false);
        List<Map<String, Object>> errors = (List<Map<String, Object>>) preview.get("errors");
        assertThat(errors).extracting(e -> e.get("sheet") + "|" + e.get("row") + "|" + e.get("column"))
                .contains("Clientes|2|Email", "Clientes|3|Nombre", "Clientes|3|Plan", "Clientes|4|Rutina",
                        "Rutinas|2|Detalle", "Rutinas|3|Día", "Rutinas|3|Reps");
        assertThat(messages(preview, "errors")).anyMatch(m -> m.contains("No tienes ningún plan activo llamado «Oro»") && m.contains("Básica"));

        assertThat(upload("/api/trainer/import", file, trainer).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(count("SELECT COUNT(*) FROM clients")).isZero();
        assertThat(count("SELECT COUNT(*) FROM workouts")).isZero();
    }

    @Test
    void topSetAndBackOff_withTargetWeight_andABackOffNeedsItsTopSet() throws Exception {
        String trainer = trainerToken();
        byte[] ok = file(Map.of(
                "Clientes", List.of(client("ana@mail.com", "Ana", "Pérez", "Premium", "R1", "")),
                "Rutinas", List.of(
                        routineRow("R1", "Fuerza", "1", "Pierna", "Sentadilla", "Aproximaciones", "2", "5", "", "90", ""),
                        routineRow("R1", "", "1", "Pierna", "Sentadilla", "Top Set", "1", "5", "1", "180", "120 kg"),
                        routineRow("R1", "", "1", "Pierna", "Sentadilla", "Back Off", "3", "8", "2", "120", "10 %"),
                        routineRow("R1", "", "1", "Pierna", "Peso muerto", "Top set", "1", "3", "", "180", "142,5"),
                        routineRow("R1", "", "1", "Pierna", "Peso muerto", "back off", "2", "5", "", "120", "120"))));
        Map<String, Object> preview = preview(ok, trainer).getBody();
        assertThat(messages(preview, "errors")).isEmpty();
        List<Map<String, Object>> days = (List<Map<String, Object>>) ((List<Map<String, Object>>) preview.get("routines")).get(0).get("days");
        List<Map<String, Object>> exercises = (List<Map<String, Object>>) days.get(0).get("exercises");
        assertThat((List<String>) exercises.get(0).get("sets")).hasSize(3)
                .anyMatch(s -> s.startsWith("Top Set") && s.contains("120")).anyMatch(s -> s.startsWith("Back Off") && s.contains("10"));
        assertThat((List<String>) exercises.get(1).get("sets")).anyMatch(s -> s.startsWith("Top Set") && s.contains("142,5"));
        assertThat(upload("/api/trainer/import", ok, trainer).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(count("SELECT COUNT(*) FROM workouts")).isEqualTo(1);

        byte[] bad = file(Map.of(
                "Clientes", List.of(client("bea@mail.com", "Bea", "Gil", "Premium", "R2", "")),
                "Rutinas", List.of(
                        routineRow("R2", "Mal", "1", "Pierna", "Sentadilla", "Back Off", "3", "8", "", "120", "100"),
                        routineRow("R2", "", "1", "Pierna", "Prensa", "Top Set", "1", "", "", "120", ""),
                        routineRow("R2", "", "1", "Pierna", "Zancada", "Top Set", "1", "8", "", "120", "mucho"))));
        Map<String, Object> wrong = preview(bad, trainer).getBody();
        assertThat(wrong.get("canImport")).isEqualTo(false);
        assertThat(messages(wrong, "errors"))
                .anyMatch(m -> m.contains("Back Off van después de una Top Set"))
                .anyMatch(m -> m.contains("indica las repeticiones"))
                .anyMatch(m -> m.contains("peso objetivo en kg"));
    }

    @Test
    void dietInUnits_withTheWeightOfOneUnit_getsItsKcalCalculated() throws Exception {
        String trainer = trainerToken();
        Map<String, String> salmon = dietRow("Comida", "14:00", "Salmón fresco", "2", "ud", "", "");
        salmon.put("Nombre de la dieta", "Unidades");
        salmon.put("Peso por unidad", "125");
        Map<String, String> egg = dietRow("Comida", "14:00", "Huevo talla L", "2", "ud", "", "");
        Map<String, String> milk = dietRow("Comida", "14:00", "Leche semidesnatada", "250", "ml", "", "");
        milk.put("Peso por unidad", "30");
        byte[] file = file(Map.of(
                "Clientes", List.of(client("ana@mail.com", "Ana", "Pérez", "Premium", "", "D-ANA")),
                "Dietas", List.of(salmon, egg, milk)));
        Map<String, Object> preview = preview(file, trainer).getBody();
        assertThat(messages(preview, "errors")).isEmpty();
        assertThat(messages(preview, "warnings")).anyMatch(m -> m.contains("solo se usa con ud"));
        assertThat(upload("/api/trainer/import", file, trainer).getStatusCode().is2xxSuccessful()).isTrue();
        Map<String, Map<String, Object>> foods = new LinkedHashMap<>();
        jdbc.queryForList("SELECT food_name, unit_grams, calories FROM diet_foods").forEach(r -> foods.put((String) r.get("food_name"), r));
        assertThat(((Number) foods.get("Salmón fresco").get("unit_grams")).doubleValue()).isEqualTo(125);
        assertThat(((Number) foods.get("Salmón fresco").get("calories")).doubleValue()).isEqualTo(540);
        // Without the weight in the Excel: the usual one of the food (an L egg weighs 58 g).
        assertThat(((Number) foods.get("Huevo talla L").get("unit_grams")).doubleValue()).isEqualTo(58);
        assertThat(foods.get("Leche semidesnatada").get("unit_grams")).isNull();
    }

    @Test
    void aClientAlreadyInTheApp_isSkipped() throws Exception {
        String trainer = trainerToken();
        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        sentEmails.clear();
        byte[] file = file(Map.of("Clientes", List.of(
                client("ANA@mail.com", "Ana", "Otra", "Premium", "", ""),
                client("bruno@mail.com", "Bruno", "Gil", "Básica", "", ""))));

        Map<String, Object> preview = preview(file, trainer).getBody();
        assertThat(preview.get("canImport")).isEqualTo(true);
        assertThat((Map<String, Object>) preview.get("totals")).containsEntry("clients", 1).containsEntry("skippedClients", 1);
        assertThat(messages(preview, "warnings")).anyMatch(m -> m.contains("ana@mail.com ya está en la app"));

        assertThat(upload("/api/trainer/import", file, trainer).getBody()).containsEntry("clients", 1);
        assertThat(count("SELECT COUNT(*) FROM clients")).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT last_name FROM clients c JOIN users u ON u.id = c.user_id WHERE u.email = 'ana@mail.com'",
                String.class)).isEqualTo("User");
    }

    @Test
    void notASpreadsheet_andOnlyTheTrainer() {
        String trainer = trainerToken();
        ResponseEntity<Map<String, Object>> bad = upload("/api/trainer/import/preview", "hola".getBytes(), trainer);
        assertThat(bad.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) bad.getBody().get("message")).contains(".xlsx");

        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(rest.exchange("/api/trainer/import/template", HttpMethod.GET, auth(client), byte[].class).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/trainer/import/invites", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    // ── File builders ───────────────────────────────────────────────────────

    private byte[] fullFile() throws Exception {
        String firstCharge = java.time.LocalDate.now().plusMonths(2).withDayOfMonth(1)
                .format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        Map<String, String> ana = client("ana@mail.com", "Ana", "Pérez Gil", "premium", "r-ana", "D-ANA");
        ana.put("Teléfono", "600 111 222");
        ana.put("Fecha de nacimiento", "14/05/1992");
        ana.put("Sexo", "mujer");
        ana.put("Próximo cobro", firstCharge);
        ana.put("Peso objetivo", "58,5");
        ana.put("Cuestionario a enviar", "Cuestionario inicial");
        Map<String, String> bruno = client("bruno@mail.com", "Bruno", "Gil", "Básica", "", "");
        bruno.put("Modalidad", "Trimestral");
        return file(Map.of(
                "Clientes", List.of(ana, bruno),
                "Rutinas", List.of(
                        routineRow("R-ANA", "Torso pierna Ana", "1", "Torso", "Press banca", "Calentamiento", "2", "12", "", "60", ""),
                        routineRow("R-ANA", "", "1", "Torso", "Press banca", "Normal", "3", "8-10", "2", "120", ""),
                        routineRow("R-ANA", "", "1", "Torso", "Press militar", "Rest-pause", "1", "", "1", "120", "8+4+3"),
                        routineRow("R-ANA", "", "2", "Pierna", "Sentadilla", "", "4", "6-8", "2", "150", ""),
                        routineRow("R-ANA", "", "2", "Pierna", "Curl femoral", "Superserie", "3", "12", "", "90", "Elevación de talones")),
                "Dietas", List.of(
                        dietRow("Desayuno", "8:00", "Copos de avena", "60", "", "230", ""),
                        dietRow("Comida", "14:00", "Pechuga de pollo", "150", "g", "165", ""),
                        dietRow("Comida", "14:00", "Arroz blanco", "70", "g", "250", ""),
                        dietRow("Comida", "14:00", "Patata", "300", "g", "230", "Sí")),
                "Suplementos", List.of(
                        row("Email", "ana@mail.com", "Suplemento", "Creatina", "Dosis", "5 g", "Hora", "8:00"),
                        row("Email", "ana@mail.com", "Suplemento", "Omega 3", "Momento", "Con la comida")),
                "Cuestionarios", List.of(
                        row("Email", "ana@mail.com", "Sección", "Salud", "Pregunta", "¿Lesiones?", "Respuesta", "Rodilla izquierda"),
                        row("Email", "ana@mail.com", "Pregunta", "¿Horas de sueño?", "Respuesta", "7"))));
    }

    private static Map<String, String> client(String email, String first, String last, String plan, String routine, String diet) {
        Map<String, String> m = row("Email", email, "Nombre", first, "Apellidos", last, "Plan", plan);
        m.put("Rutina", routine);
        m.put("Dieta", diet);
        return m;
    }

    private static Map<String, String> routineRow(String code, String name, String day, String dayName, String exercise, String type,
                                                  String sets, String reps, String rir, String rest, String detail) {
        Map<String, String> m = row("Código", code, "Nombre de la rutina", name, "Día", day, "Nombre del día", dayName,
                "Ejercicio", exercise, "Tipo", type, "Series", sets, "Reps", reps);
        m.put("RIR", rir);
        m.put("Descanso", rest);
        m.put("Detalle", detail);
        if (!name.isEmpty()) m.put("Nivel", "Intermedio");
        return m;
    }

    private static Map<String, String> dietRow(String meal, String time, String food, String qty, String unit, String kcal, String alternative) {
        Map<String, String> m = row("Código", "d-ana", "Nombre de la dieta", food.equals("Copos de avena") ? "Definición Ana" : "",
                "Comida", meal, "Hora", time, "Alimento", food, "Cantidad", qty);
        m.put("Unidad", unit);
        m.put("Kcal", kcal);
        m.put("Alternativa", alternative);
        return m;
    }

    private static Map<String, String> row(String... kv) {
        Map<String, String> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return m;
    }

    /** The downloaded template with these rows added after its examples, as a trainer would fill it. */
    private byte[] file(Map<String, List<Map<String, String>>> sheets) throws Exception {
        byte[] template = rest.exchange("/api/trainer/import/template", HttpMethod.GET, auth(trainerToken()), byte[].class).getBody();
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(template)); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            for (var e : sheets.entrySet()) {
                Sheet sheet = wb.getSheet(e.getKey());
                Map<String, Integer> cols = new LinkedHashMap<>();
                for (Cell c : sheet.getRow(0)) cols.put(key(c.getStringCellValue()), c.getColumnIndex());
                // Without the grey examples, so the row numbers in the asserts are 2, 3…
                for (int r = sheet.getLastRowNum(); r >= 1; r--) {
                    if (sheet.getRow(r) != null) sheet.removeRow(sheet.getRow(r));
                }
                int r = 1;
                for (Map<String, String> values : e.getValue()) {
                    Row row = sheet.createRow(r++);
                    values.forEach((header, value) -> {
                        Integer col = cols.get(key(header));
                        if (col == null) throw new IllegalArgumentException("No column " + header + " in " + e.getKey());
                        if (!value.isEmpty()) row.createCell(col).setCellValue(value);
                    });
                }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    private static String key(String header) {
        String s = Normalizer.normalize(header.replaceAll("\\(.*", "").replace("*", ""), Normalizer.Form.NFD).replaceAll("\\p{M}", "");
        return s.toLowerCase().trim();
    }

    private ResponseEntity<Map<String, Object>> preview(byte[] file, String token) {
        return upload("/api/trainer/import/preview", file, token);
    }

    private ResponseEntity<Map<String, Object>> upload(String url, byte[] file, String token) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.APPLICATION_OCTET_STREAM);
        body.add("file", new HttpEntity<>(new ByteArrayResource(file) {
            @Override
            public String getFilename() {
                return "clientes.xlsx";
            }
        }, part));
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        headers.setBearerAuth(token);
        return rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    private static List<String> messages(Map<String, Object> preview, String kind) {
        return ((List<Map<String, Object>>) preview.get(kind)).stream().map(i -> (String) i.get("message")).toList();
    }
}
