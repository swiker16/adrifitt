package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.Map;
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

/** Errors reach the user in Spanish and say what is wrong (and which field). */
class ErrorMessagesIT extends AbstractIntegrationTest {

    @Test
    void validationSaysWhichFieldInSpanish() {
        ResponseEntity<Map<String, Object>> r = post("/api/plans", Map.of(), trainerToken());
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        @SuppressWarnings("unchecked")
        Map<String, String> fields = (Map<String, String>) r.getBody().get("fieldErrors");
        assertThat(fields).containsEntry("name", "Indica el nombre");
        assertThat((String) r.getBody().get("message")).isNotBlank().doesNotContain("Validation failed");
    }

    @Test
    void frameworkDefaultMessagesNameTheField() {
        Map<String, Object> body = new HashMap<>();
        body.put("name", "Plan X");
        body.put("monthlyPrice", -5);
        body.put("reviewFrequencyDays", 7);
        ResponseEntity<Map<String, Object>> r = post("/api/plans", body, trainerToken());
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat((String) r.getBody().get("message")).isEqualTo("El precio debe ser cero o positivo");
    }

    @Test
    void wrongDateFormatNamesTheField() {
        Long id = createClient(trainerToken(), "fechas", "fechas@mail.com", "secret123");
        ResponseEntity<Map<String, Object>> r = put("/api/clients/" + id, Map.of("birthDate", "32/13/2020"), trainerToken());
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat((String) r.getBody().get("message")).isEqualTo("Fecha de nacimiento: la fecha no tiene un formato válido.");
    }

    @Test
    void forbiddenNotFoundAndExpiredSessionInSpanish() {
        Long id = createClient(trainerToken(), "permisos", "permisos@mail.com", "secret123");
        String client = login("permisos", "secret123");
        ResponseEntity<Map<String, Object>> forbidden = get("/api/leads", client);
        assertThat(forbidden.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(forbidden.getBody()).containsEntry("message", "No tienes permiso para hacer esto.");

        ResponseEntity<Map<String, Object>> missing = get("/api/clients/999999", trainerToken());
        assertThat(missing.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat((String) missing.getBody().get("message")).startsWith("No se ha encontrado el cliente");

        ResponseEntity<Map<String, Object>> noRoute = get("/api/no-existe", trainerToken());
        assertThat(noRoute.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(noRoute.getBody()).containsEntry("message", "No se ha encontrado lo que buscas.");

        ResponseEntity<Map<String, Object>> expired = get("/api/clients/" + id, "token-caducado");
        assertThat(expired.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(expired.getBody()).containsEntry("message", "Tu sesión ha caducado. Vuelve a iniciar sesión.");
    }

    @Test
    void duplicatePlanNameInSpanish() {
        Map<String, Object> body = new HashMap<>();
        body.put("name", "Premium");
        body.put("monthlyPrice", 50);
        body.put("reviewFrequencyDays", 7);
        ResponseEntity<Map<String, Object>> r = post("/api/plans", body, trainerToken());
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(r.getBody()).containsEntry("message", "Ya existe un plan con ese nombre");
    }

    @Test
    void analysisUploadFromThePhoneSaysWhatIsWrong() {
        createClient(trainerToken(), "analitica", "analitica@mail.com", "secret123");
        String client = login("analitica", "secret123");
        byte[] pdf = "%PDF-1.4 prueba".getBytes();

        assertThat(uploadAnalysis(client, "Analítica", "2026-09-01", null).getBody())
                .extractingByKey("message").asString().startsWith("No se ha recibido el archivo");
        assertThat(uploadAnalysis(client, "Analítica", "01/09/2026", pdf).getBody())
                .containsEntry("message", "La fecha de la analítica no es válida. Elígela de nuevo en el calendario.");
        assertThat(uploadAnalysis(client, "Analítica", "", pdf).getBody())
                .containsEntry("message", "La fecha de la analítica no es válida. Elígela de nuevo en el calendario.");
        assertThat(uploadAnalysis(client, " ", "2026-09-01", pdf).getBody())
                .containsEntry("message", "Ponle un título a la analítica.");
        assertThat(uploadAnalysis(client, "Analítica", "2999-01-01", pdf).getBody())
                .containsEntry("message", "La fecha de la analítica no puede ser futura.");
        assertThat(uploadAnalysis(client, "Analítica", "2026-09-01", "no soy un pdf".getBytes()).getBody())
                .containsEntry("message", "El archivo no es un PDF válido.");
        assertThat(uploadAnalysis(client, "Analítica", "2026-09-01", pdf).getStatusCode()).isEqualTo(HttpStatus.CREATED);
    }

    private ResponseEntity<Map<String, Object>> uploadAnalysis(String token, String title, String date, byte[] pdf) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("title", title);
        body.add("analysisDate", date);
        if (pdf != null) {
            HttpHeaders part = new HttpHeaders();
            part.setContentType(MediaType.APPLICATION_PDF);
            body.add("file", new HttpEntity<>(new ByteArrayResource(pdf) {
                @Override
                public String getFilename() {
                    return "analitica.pdf";
                }
            }, part));
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/client/analyses", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }
}
