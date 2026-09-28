package com.adrifit.backend.report;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/** Plans with body measurements ask for the client's zones (women / men) in every check-in. */
class ReportMeasurementsIT extends AbstractIntegrationTest {

    @Test
    void premiumWoman_mustSendHerMeasurements() {
        String trainer = trainerToken();
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        jdbc.update("UPDATE clients SET sex = 'MUJER' WHERE id = ?", clientId);
        String client = login("ana", "ana12345");

        Map<String, Object> form = get("/api/reports/form", client).getBody();
        assertThat(form).containsEntry("measurementsRequired", true);
        assertThat((List<?>) form.get("measurements")).hasSize(8);
        assertThat(form.toString()).contains("Glúteo", "Gemelo (D)");

        assertThat(submit(client, null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        String women = "{\"pecho\":90,\"cintura\":70.5,\"brazo\":28,\"muslo_d\":55,\"muslo_i\":55,\"gluteo\":98,\"gemelo_d\":35,\"gemelo_i\":35}";
        ResponseEntity<Map<String, Object>> ok = submit(client, women);
        assertThat(ok.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> values = (List<Map<String, Object>>) ok.getBody().get("measurements");
        assertThat(values).hasSize(8);
        assertThat(values.get(1)).containsEntry("key", "cintura").containsEntry("label", "Cintura").containsEntry("value", 70.5);

        // The trainer sees them in the report list.
        assertThat(getList("/api/clients/" + clientId + "/reports", trainer).getBody().get(0).toString()).contains("Glúteo");
    }

    @Test
    void basicPlan_noMeasurements() {
        String trainer = trainerToken();
        createClient(trainer, "leo", "leo@mail.com", "leo12345", "Básica");
        String client = login("leo", "leo12345");
        Map<String, Object> form = get("/api/reports/form", client).getBody();
        assertThat(form).containsEntry("measurementsRequired", false);
        assertThat((List<?>) form.get("measurements")).isEmpty();
        ResponseEntity<Map<String, Object>> ok = submit(client, null);
        assertThat(ok.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat((List<?>) ok.getBody().get("measurements")).isEmpty();
    }

    private ResponseEntity<Map<String, Object>> submit(String token, String measurementsJson) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("weight", "65.2");
        if (measurementsJson != null) {
            body.add("measurements", measurementsJson);
        }
        for (int i = 0; i < 4; i++) {
            final int n = i;
            HttpHeaders part = new HttpHeaders();
            part.setContentType(MediaType.IMAGE_PNG);
            body.add("files", new HttpEntity<>(new org.springframework.core.io.ByteArrayResource(png()) {
                @Override
                public String getFilename() {
                    return "f" + n + ".png";
                }
            }, part));
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/reports", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }
}
