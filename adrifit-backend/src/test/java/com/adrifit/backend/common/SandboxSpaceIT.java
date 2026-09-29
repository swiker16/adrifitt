package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Test space: the test trainer and his clients never see the real trainer's clients, and the real
 * trainer never sees them.
 */
class SandboxSpaceIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String real;
    private String test;

    @BeforeEach
    void setUp() {
        real = trainerToken();
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        test = login(TEST_TRAINER, TEST_PASSWORD);
    }

    @Test
    void eachTrainerOnlySeesHisOwnClients() {
        Long realClient = createClient(real, "real1", "real1@mail.com", "secret123");
        Long testClient = createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        assertThat(count("SELECT COUNT(*) FROM clients WHERE id = ? AND sandbox = TRUE", testClient)).isEqualTo(1);
        assertThat(count("SELECT COUNT(*) FROM users u JOIN clients c ON c.user_id = u.id WHERE c.id = ? AND u.sandbox = TRUE", testClient)).isEqualTo(1);

        assertThat(ids(getList("/api/clients", real).getBody())).contains(realClient).doesNotContain(testClient);
        assertThat(ids(getList("/api/clients", test).getBody())).containsExactly(testClient);

        // Not even by id (detail, sub-resources, chat).
        assertThat(get("/api/clients/" + testClient, real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/clients/" + testClient + "/workout-logs", real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/messages/clients/" + realClient, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/clients/" + realClient, real).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(get("/api/clients/" + testClient, test).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void checkInsPaymentsAndMessagesStayInTheirSpace() {
        createClient(real, "real2", "real2@mail.com", "secret123");
        createClient(test, "prueba2", "prueba2@mail.com", "secret123");
        assertThat(submitReport(login("real2", "secret123"), 70.5, "real", 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(submitReport(login("prueba2", "secret123"), 60.5, "prueba", 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        post("/api/messages/me", Map.of("content", "Hola desde pruebas"), login("prueba2", "secret123"));

        assertThat(getList("/api/reports", real).getBody()).extracting(r -> r.get("comments")).containsExactly("real");
        assertThat(getList("/api/reports", test).getBody()).extracting(r -> r.get("comments")).containsExactly("prueba");
        assertThat(getList("/api/payments", real).getBody()).allSatisfy(p -> assertThat(p.toString()).doesNotContain("prueba2"));
        assertThat(getList("/api/messages/conversations", real).getBody().toString()).doesNotContain("Hola desde pruebas");
        assertThat(getList("/api/messages/conversations", test).getBody().toString()).contains("Hola desde pruebas");
    }

    @Test
    void websiteRequestsAreForTheRealTrainerOnly_andSharedSettingsAreReadOnlyForTheTestOne() {
        post("/api/public/leads", Map.of("firstName", "Web", "lastName", "Cliente", "email", "web@mail.com", "phone", "600111222",
                "objective", "Quiero ponerme en forma este año", "consent", true, "sex", "MUJER"), null);
        assertThat(getList("/api/leads", real).getBody()).isNotEmpty();
        assertThat(getList("/api/leads", test).getBody()).isEmpty();

        var plan = post("/api/plans", Map.of("name", "Plan pruebas", "monthlyPrice", 10, "reviewFrequencyDays", 7), test);
        assertThat(plan.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) plan.getBody().get("message")).contains("cuenta de pruebas");
        assertThat(put("/api/payments/bank-details", Map.of("holder", "X", "iban", "ES9121000418450200051332"), test).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(getList("/api/plans", test).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    @Test
    void loginSaysItIsTheTestAccount() {
        var r = post("/api/auth/login", Map.of("username", TEST_TRAINER, "password", TEST_PASSWORD), null);
        assertThat(r.getBody()).containsEntry("sandbox", true);
        var normal = post("/api/auth/login", Map.of("username", TRAINER_USERNAME, "password", TRAINER_PASSWORD), null);
        assertThat(normal.getBody()).containsEntry("sandbox", false);
    }

    @Test
    void libraryAndGeneralTasksOfTheTestTrainerAreOnlyHis() {
        Long testWorkout = id(post("/api/workouts", Map.of("name", "Rutina de pruebas"), test));
        Long testDiet = id(post("/api/trainer/diets", Map.of("name", "Dieta de pruebas"), test));
        post("/api/tasks", Map.of("title", "Tarea de pruebas"), test);
        Long realWorkout = id(post("/api/workouts", Map.of("name", "Rutina real"), real));

        assertThat(getList("/api/workouts", real).getBody().toString()).contains("Rutina real").doesNotContain("Rutina de pruebas");
        assertThat(getList("/api/trainer/diets", real).getBody().toString()).doesNotContain("Dieta de pruebas");
        assertThat(getList("/api/tasks", real).getBody().toString()).doesNotContain("Tarea de pruebas");
        assertThat(get("/api/workouts/" + testWorkout, real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(get("/api/trainer/diets/" + testDiet, real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(getList("/api/workouts", test).getBody().toString()).contains("Rutina de pruebas").doesNotContain("Rutina real");
        assertThat(getList("/api/tasks", test).getBody().toString()).contains("Tarea de pruebas");
        assertThat(get("/api/workouts/" + realWorkout, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void publicReviewsAreOnlyFromRealClients() {
        createClient(real, "resena-real", "resena-real@mail.com", "secret123");
        createClient(test, "resena-prueba", "resena-prueba@mail.com", "secret123");
        post("/api/testimonials/me", Map.of("rating", 5, "content", "Reseña de un cliente real, estoy encantada con el plan"), login("resena-real", "secret123"));
        post("/api/testimonials/me", Map.of("rating", 5, "content", "Reseña de un cliente de pruebas que nadie debe ver"), login("resena-prueba", "secret123"));
        jdbc.update("UPDATE testimonials SET visible = TRUE");
        String published = getList("/api/public/testimonials", null).getBody().toString();
        assertThat(published).contains("cliente real").doesNotContain("cliente de pruebas");
        assertThat(getList("/api/testimonials", real).getBody().toString()).doesNotContain("cliente de pruebas");
    }

    @Test
    void requestsMadeWhileTestingAndTheirEmailsAreOnlyForTheTestTrainer() {
        post("/api/public/leads", Map.of("firstName", "Solicitud", "lastName", "Prueba", "email", "solicitud.prueba@mail.com",
                "phone", "600111333", "objective", "Probando el formulario de la web", "consent", true, "sex", "HOMBRE"), null);
        Long lead = count("SELECT MAX(id) FROM leads WHERE email = ?", "solicitud.prueba@mail.com");
        jdbc.update("UPDATE leads SET sandbox = TRUE WHERE id = ?", lead);   // what SandboxAccounts does with old requests
        jdbc.update("UPDATE email_messages SET sandbox = TRUE WHERE client_id IS NULL");

        assertThat(getList("/api/leads", real).getBody().toString()).doesNotContain("solicitud.prueba@mail.com");
        assertThat(get("/api/leads/" + lead, real).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(getList("/api/leads", test).getBody().toString()).contains("solicitud.prueba@mail.com");

        // The test trainer carries on with it: the e-mail stays in the test space.
        assertThat(post("/api/leads/" + lead + "/questionnaire", Map.of(), test).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE to_address = ? AND sandbox = FALSE", "solicitud.prueba@mail.com")).isZero();
        assertThat(getList("/api/emails", real).getBody().toString()).doesNotContain("solicitud.prueba@mail.com");
    }

    @Test
    void theDeveloperCanBeARealClientWithTheEmailOfATestAccount() {
        // A test client uses the developer's e-mail…
        Long testClient = createClient(test, "yo-pruebas", "yo@mail.com", "secret123");
        // …and he asks to train for real with that same e-mail on the website.
        assertThat(post("/api/public/leads", Map.of("firstName", "Iker", "lastName", "Real", "email", "yo@mail.com", "phone", "600222333",
                "objective", "Quiero entrenar de verdad con Adri", "consent", true, "sex", "HOMBRE"), null).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(getList("/api/leads", real).getBody().toString()).contains("yo@mail.com");

        // Adri creates the account (same as accepting the request): the test account gives up the e-mail.
        Long realClient = createClient(real, "yo-real", "yo@mail.com", "secret123");
        assertThat(realClient).isNotNull();
        assertThat(count("SELECT COUNT(*) FROM users u JOIN clients c ON c.user_id = u.id WHERE c.id = ? AND u.email LIKE 'prueba-%@adrifit.invalid'", testClient)).isEqualTo(1);
        assertThat(login("yo-pruebas", "secret123")).isNotBlank();
    }

    private static List<Long> ids(List<Map<String, Object>> list) {
        return list.stream().map(c -> ((Number) c.get("id")).longValue()).toList();
    }
}
