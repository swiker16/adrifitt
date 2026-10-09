package com.adrifit.backend.report;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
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

/** The client's check-in (POST /api/reports) keeps the pose of each photo, the energy and the adherence. */
class ReportCheckInDetailsIT extends AbstractIntegrationTest {

    private String trainer;
    private String client;
    private Long clientId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        // Básica: no body measurements to send.
        clientId = createClient(trainer, "marta", "marta@mail.com", "marta12345", "Básica");
        client = login("marta", "marta12345");
    }

    @Test
    void checkIn_storesPosesEnergyAndAdherence() {
        MultiValueMap<String, Object> body = form(5);
        // Same order as the files; any case; blank or missing = OTHER (5th photo).
        List.of("FRONT", "side", "BACK", "").forEach(p -> body.add("poses", p));
        body.add("energyLevel", "7");
        body.add("dietAdherence", "85");
        body.add("trainingAdherence", "90");

        ResponseEntity<Map<String, Object>> created = send(body);
        assertThat(created.getStatusCode()).as(String.valueOf(created.getBody())).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("energyLevel", 7).containsEntry("dietAdherence", 85)
                .containsEntry("trainingAdherence", 90);
        assertThat(poses(created.getBody())).containsExactly("FRONT", "SIDE", "BACK", "OTHER", "OTHER");

        Long reportId = id(created);
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT energy_level, diet_adherence, training_adherence FROM weekly_reports WHERE id = ?", reportId);
        assertThat(((Number) row.get("energy_level")).intValue()).isEqualTo(7);
        assertThat(((Number) row.get("diet_adherence")).intValue()).isEqualTo(85);
        assertThat(((Number) row.get("training_adherence")).intValue()).isEqualTo(90);
        assertThat(jdbc.queryForList("SELECT pose FROM progress_photos WHERE report_id = ? ORDER BY id", String.class, reportId))
                .containsExactly("FRONT", "SIDE", "BACK", "OTHER", "OTHER");

        // The trainer sees the same, and the client's gallery can filter those photos by pose.
        Map<String, Object> forTrainer = get("/api/reports/" + reportId, trainer).getBody();
        assertThat(forTrainer).containsEntry("energyLevel", 7);
        assertThat(poses(forTrainer)).containsExactly("FRONT", "SIDE", "BACK", "OTHER", "OTHER");
        assertThat(getList("/api/photos/me", client).getBody()).extracting(p -> p.get("pose"))
                .contains("FRONT", "SIDE", "BACK");
    }

    @Test
    void checkIn_withRightAndLeftProfile_upToSevenPhotos() {
        MultiValueMap<String, Object> body = form(7);
        List.of("FRONT", "side_right", "SIDE_LEFT", "BACK", "OTHER").forEach(p -> body.add("poses", p));
        ResponseEntity<Map<String, Object>> created = send(body);
        assertThat(created.getStatusCode()).as(String.valueOf(created.getBody())).isEqualTo(HttpStatus.CREATED);
        assertThat(poses(created.getBody())).containsExactly("FRONT", "SIDE_RIGHT", "SIDE_LEFT", "BACK", "OTHER", "OTHER", "OTHER");
        assertThat(jdbc.queryForList("SELECT pose FROM progress_photos WHERE report_id = ? ORDER BY id", String.class, id(created)))
                .containsExactly("FRONT", "SIDE_RIGHT", "SIDE_LEFT", "BACK", "OTHER", "OTHER", "OTHER");

        ResponseEntity<Map<String, Object>> eight = send(form(8));
        assertThat(eight.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) eight.getBody().get("message")).contains("entre 4 y 7");
    }

    @Test
    void checkIn_withoutTheNewFields_worksAsBefore() {
        ResponseEntity<Map<String, Object>> created = send(form(4));
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody().get("energyLevel")).isNull();
        assertThat(created.getBody().get("dietAdherence")).isNull();
        assertThat(created.getBody().get("trainingAdherence")).isNull();
        assertThat(poses(created.getBody())).containsExactly("OTHER", "OTHER", "OTHER", "OTHER");
    }

    @Test
    void outOfRangeValuesOrUnknownPoses_rejectTheWholeCheckIn() {
        assertRejected(Map.of("energyLevel", "0"), "El nivel de energía debe estar entre 1 y 10");
        assertRejected(Map.of("energyLevel", "11"), "El nivel de energía debe estar entre 1 y 10");
        assertRejected(Map.of("dietAdherence", "101"), "La adherencia a la dieta debe estar entre 0 y 100");
        assertRejected(Map.of("trainingAdherence", "-1"), "La adherencia al entrenamiento debe estar entre 0 y 100");
        assertRejected(Map.of("poses", "TOP"), "La pose «TOP» no es válida");

        MultiValueMap<String, Object> tooManyPoses = form(4);
        List.of("FRONT", "SIDE", "BACK", "OTHER", "FRONT").forEach(p -> tooManyPoses.add("poses", p));
        ResponseEntity<Map<String, Object>> rejected = send(tooManyPoses);
        assertThat(rejected.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) rejected.getBody().get("message")).contains("más poses que fotos");

        MultiValueMap<String, Object> notANumber = form(4);
        notANumber.add("energyLevel", "mucha");
        ResponseEntity<Map<String, Object>> badType = send(notANumber);
        assertThat(badType.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat((String) badType.getBody().get("message")).contains("Nivel de energía");

        assertThat(count("SELECT COUNT(*) FROM weekly_reports WHERE client_id = ?", clientId)).isZero();
        assertThat(count("SELECT COUNT(*) FROM progress_photos WHERE client_id = ?", clientId)).isZero();
    }

    private void assertRejected(Map<String, String> fields, String message) {
        MultiValueMap<String, Object> body = form(4);
        fields.forEach(body::add);
        ResponseEntity<Map<String, Object>> response = send(body);
        assertThat(response.getStatusCode()).as(fields.toString()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) response.getBody().get("message")).contains(message);
    }

    /** Weight and {@code photos} PNG files; each test adds the rest. */
    private static MultiValueMap<String, Object> form(int photos) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("weight", "64.5");
        for (int i = 0; i < photos; i++) {
            final int n = i;
            HttpHeaders part = new HttpHeaders();
            part.setContentType(MediaType.IMAGE_PNG);
            body.add("files", new HttpEntity<>(new ByteArrayResource(png()) {
                @Override
                public String getFilename() {
                    return "foto" + n + ".png";
                }
            }, part));
        }
        return body;
    }

    private ResponseEntity<Map<String, Object>> send(MultiValueMap<String, Object> body) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(client);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/reports", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    @SuppressWarnings("unchecked")
    private static List<Object> poses(Map<String, Object> report) {
        return ((List<Map<String, Object>>) report.get("photos")).stream().map(p -> p.get("pose")).toList();
    }
}
