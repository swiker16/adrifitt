package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/**
 * Test space, lookups by id: whatever the trainer of one space asks for by id (in the URL or in the
 * body), if it belongs to the other space it is not found. These URLs are not covered by
 * ClientSpaceInterceptor: the services check it themselves (SpaceGuard).
 */
class SandboxByIdIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    private String real;
    private String test;
    private Long realClient;
    private String realClientToken;
    private Long testClient;
    private String testClientToken;

    @BeforeEach
    void setUp() {
        real = trainerToken();
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        test = login(TEST_TRAINER, TEST_PASSWORD);
        realClient = createClient(real, "real-id", "real-id@mail.com", "secret123");
        realClientToken = login("real-id", "secret123");
        testClient = createClient(test, "prueba-id", "prueba-id@mail.com", "secret123");
        testClientToken = login("prueba-id", "secret123");
    }

    @Test
    void emailsOfTheOtherSpace_areNotFound() {
        Long realWelcome = count("SELECT id FROM email_messages WHERE client_id = ? AND type = 'WELCOME'", realClient);
        Long testWelcome = count("SELECT id FROM email_messages WHERE client_id = ? AND type = 'WELCOME'", testClient);
        // An e-mail without client (password reset of the real trainer).
        post("/api/public/password-reset", Map.of("emailOrUsername", TRAINER_USERNAME), null);
        Long realReset = count("SELECT MAX(id) FROM email_messages WHERE client_id IS NULL AND type = 'PASSWORD_RESET'");

        assertThat(status(HttpMethod.GET, "/api/emails/" + realWelcome, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/emails/" + realReset, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/emails/" + testWelcome, null, real)).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(status(HttpMethod.GET, "/api/emails/" + realWelcome, null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.GET, "/api/emails/" + realReset, null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.GET, "/api/emails/" + testWelcome, null, test)).isEqualTo(HttpStatus.OK);
    }

    @Test
    void emailsOfADeletedClient_goWithHim() {
        Long testWelcome = count("SELECT id FROM email_messages WHERE client_id = ? AND type = 'WELCOME'", testClient);
        Long realEmails = count("SELECT COUNT(*) FROM email_messages WHERE client_id = ?", realClient);
        assertThat(status(HttpMethod.DELETE, "/api/clients/" + testClient, null, test)).isEqualTo(HttpStatus.NO_CONTENT);

        // GDPR: his e-mails are personal data, deleted with him (before, they stayed without client).
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE id = ?", testWelcome)).isZero();
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE LOWER(to_address) = 'prueba-id@mail.com'")).isZero();
        assertThat(getList("/api/emails", test).getBody().toString()).doesNotContain("prueba-id@mail.com");
        // The other space's client keeps his.
        assertThat(count("SELECT COUNT(*) FROM email_messages WHERE client_id = ?", realClient)).isEqualTo(realEmails);
    }

    @Test
    void checkInsAndPhotosOfTheOtherSpace_areNotFound() {
        assertThat(submitReport(realClientToken, 70.5, "real", 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(submitReport(testClientToken, 60.5, "prueba", 4).getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long realReport = count("SELECT id FROM weekly_reports WHERE client_id = ?", realClient);
        Long testReport = count("SELECT id FROM weekly_reports WHERE client_id = ?", testClient);
        Long realPhoto = count("SELECT MIN(id) FROM progress_photos WHERE client_id = ?", realClient);
        Long testPhoto = count("SELECT MIN(id) FROM progress_photos WHERE client_id = ?", testClient);

        assertThat(status(HttpMethod.GET, "/api/reports/" + realReport, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.PATCH, "/api/reports/" + realReport + "/feedback", Map.of("coachFeedback", "Desde pruebas"), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.PUT, "/api/reports/" + realReport, Map.of("weight", 50), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.DELETE, "/api/reports/" + realReport, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/photos/" + realPhoto + "/content", null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.PATCH, "/api/photos/" + realPhoto + "/comment", Map.of("comment", "Desde pruebas"), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/reports/" + testReport, null, real)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/photos/" + testPhoto + "/content", null, real)).isEqualTo(HttpStatus.NOT_FOUND);

        // Nothing was changed, and each trainer still reaches his own.
        assertThat(jdbc.queryForMap("SELECT status, coach_feedback, weight FROM weekly_reports WHERE id = ?", realReport))
                .containsEntry("status", "PENDING").containsEntry("coach_feedback", null);
        assertThat(count("SELECT COUNT(*) FROM progress_photos WHERE id = ? AND trainer_comment IS NULL", realPhoto)).isEqualTo(1);
        assertThat(status(HttpMethod.GET, "/api/reports/" + realReport, null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.GET, "/api/photos/" + realPhoto + "/content", null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.GET, "/api/reports/" + testReport, null, test)).isEqualTo(HttpStatus.OK);
    }

    @Test
    void analysesAndVideosOfTheOtherSpace_areNotFound() {
        Long analysis = id(multipart("/api/client/analyses", "file", "analitica.pdf", MediaType.APPLICATION_PDF,
                "%PDF-1.4 prueba".getBytes(StandardCharsets.ISO_8859_1),
                Map.of("title", "Analítica", "analysisDate", "2026-09-01"), realClientToken));
        Long video = id(multipart("/api/videos/me", "file", "clip.mp4", MediaType.parseMediaType("video/mp4"), video(),
                Map.of("exerciseName", "Sentadilla"), realClientToken));

        assertThat(status(HttpMethod.GET, "/api/analyses/" + analysis, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/analyses/" + analysis + "/content", null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.PATCH, "/api/analyses/" + analysis + "/review", Map.of("trainerInternalNote", "x"), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/videos/" + video + "/link", null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.PATCH, "/api/videos/" + video + "/feedback", Map.of("feedback", "Desde pruebas"), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.DELETE, "/api/videos/" + video, null, test)).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(jdbc.queryForObject("SELECT status FROM client_analyses WHERE id = ?", String.class, analysis)).isEqualTo("UPLOADED");
        assertThat(count("SELECT COUNT(*) FROM technique_videos WHERE id = ? AND feedback IS NULL", video)).isEqualTo(1);
        assertThat(status(HttpMethod.GET, "/api/analyses/" + analysis, null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.GET, "/api/videos/" + video + "/link", null, real)).isEqualTo(HttpStatus.OK);
    }

    @Test
    void paymentsAndRefundsOfTheOtherSpace_cannotBeTouched() {
        Long payment = count("SELECT id FROM payments WHERE client_id = ?", realClient);

        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/cash", Map.of(), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/transfer", Map.of(), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/cancel", Map.of(), test)).isEqualTo(HttpStatus.NOT_FOUND);
        // A new charge for a client of the other space (id in the body).
        assertThat(status(HttpMethod.POST, "/api/payments", Map.of("clientId", realClient, "amount", 10, "concept", "Desde pruebas"), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM payments WHERE client_id = ?", realClient)).isEqualTo(1);

        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/cash", Map.of(), real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/refund", Map.of(), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(jdbc.queryForObject("SELECT status FROM payments WHERE id = ?", String.class, payment)).isEqualTo("PAID");
        assertThat(status(HttpMethod.POST, "/api/payments/" + payment + "/refund", Map.of(), real)).isEqualTo(HttpStatus.OK);

        // …and the other way round.
        Long testPayment = count("SELECT id FROM payments WHERE client_id = ?", testClient);
        assertThat(status(HttpMethod.POST, "/api/payments/" + testPayment + "/cash", Map.of(), real)).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void tasksAndReviewsOfTheOtherSpace_cannotBeTouched() {
        Long clientTask = id(post("/api/tasks", Map.of("title", "Llamar a la clienta", "clientId", realClient), real));
        Long generalTask = id(post("/api/tasks", Map.of("title", "Tarea general real"), real));
        assertThat(status(HttpMethod.POST, "/api/testimonials/me",
                Map.of("rating", 5, "content", "Reseña de una clienta real, encantada con el plan"), realClientToken))
                .isEqualTo(HttpStatus.CREATED);
        Long review = count("SELECT id FROM testimonials WHERE client_id = ?", realClient);

        for (Long task : new Long[]{clientTask, generalTask}) {
            assertThat(status(HttpMethod.PUT, "/api/tasks/" + task, Map.of("title", "Cambiada"), test)).isEqualTo(HttpStatus.NOT_FOUND);
            assertThat(status(HttpMethod.PATCH, "/api/tasks/" + task + "/complete", Map.of(), test)).isEqualTo(HttpStatus.NOT_FOUND);
            assertThat(status(HttpMethod.DELETE, "/api/tasks/" + task, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        }
        assertThat(status(HttpMethod.POST, "/api/tasks", Map.of("title", "Con cliente real", "clientId", realClient), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        boolean visible = Boolean.TRUE.equals(jdbc.queryForObject("SELECT visible FROM testimonials WHERE id = ?", Boolean.class, review));
        assertThat(status(HttpMethod.PATCH, "/api/testimonials/" + review + "/visibility", Map.of("visible", !visible), test))
                .isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(count("SELECT COUNT(*) FROM trainer_tasks WHERE id IN (?, ?) AND status = 'PENDING' AND title <> 'Cambiada'",
                clientTask, generalTask)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT visible FROM testimonials WHERE id = ?", Boolean.class, review)).isEqualTo(visible);
        assertThat(status(HttpMethod.PATCH, "/api/tasks/" + generalTask + "/complete", Map.of(), real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.PATCH, "/api/testimonials/" + review + "/visibility", Map.of("visible", !visible), real))
                .isEqualTo(HttpStatus.OK);
    }

    @Test
    void routinePdfAndAssignmentsNeverMixTheSpaces() {
        Long realWorkout = id(post("/api/workouts", Map.of("name", "Rutina real"), real));
        Long testWorkout = id(post("/api/workouts", Map.of("name", "Rutina de pruebas"), test));
        Long realDiet = id(post("/api/trainer/diets", Map.of("name", "Dieta real"), real));

        // PDF of his own routine for a client of the other space (the client id is not under /clients/).
        assertThat(status(HttpMethod.GET, "/api/workouts/" + testWorkout + "/pdf/" + realClient, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/workouts/" + realWorkout + "/pdf/" + realClient, null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        // A routine / diet of the other space assigned to his own client (ids in the body).
        assertThat(status(HttpMethod.POST, "/api/workouts/clients/" + testClient + "/assign", Map.of("workoutId", realWorkout), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.POST, "/api/clients/" + testClient + "/diets/assign", Map.of("dietId", realDiet), test))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM client_workouts WHERE client_id = ?", testClient)).isZero();
        assertThat(count("SELECT COUNT(*) FROM client_diets WHERE client_id = ?", testClient)).isZero();
        // The routine / diet of a client of the other space.
        assertThat(status(HttpMethod.GET, "/api/workouts/clients/" + realClient + "/active", null, test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(status(HttpMethod.GET, "/api/clients/" + realClient + "/diets/active", null, test)).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(status(HttpMethod.GET, "/api/workouts/" + realWorkout + "/pdf/" + realClient, null, real)).isEqualTo(HttpStatus.OK);
        assertThat(status(HttpMethod.POST, "/api/workouts/clients/" + testClient + "/assign", Map.of("workoutId", testWorkout), test))
                .isEqualTo(HttpStatus.OK);
    }

    private HttpStatusCode status(HttpMethod method, String url, Object body, String token) {
        return rest.exchange(url, method, entity(body, token), String.class).getStatusCode();
    }

    private org.springframework.http.ResponseEntity<Map<String, Object>> multipart(String url, String part, String filename,
                                                                                   MediaType type, byte[] bytes,
                                                                                   Map<String, String> fields, String token) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders partHeaders = new HttpHeaders();
        partHeaders.setContentType(type);
        body.add(part, new HttpEntity<>(new ByteArrayResource(bytes) {
            @Override
            public String getFilename() {
                return filename;
            }
        }, partHeaders));
        fields.forEach(body::add);
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        var response = rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
        assertThat(response.getStatusCode()).as(url + " " + response.getBody()).isEqualTo(HttpStatus.CREATED);
        return response;
    }

    /** Minimal MP4 header ("ftyp" box) followed by filler bytes. */
    private static byte[] video() {
        byte[] bytes = new byte[2048];
        byte[] head = "\0\0\0\u0018ftypisom".getBytes(StandardCharsets.ISO_8859_1);
        System.arraycopy(head, 0, bytes, 0, head.length);
        return bytes;
    }
}
