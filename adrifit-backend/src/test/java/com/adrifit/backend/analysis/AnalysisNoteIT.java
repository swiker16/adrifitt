package com.adrifit.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.nio.charset.StandardCharsets;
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

/** The trainer's internal note on a blood test is for the trainer only: no client response carries it. */
class AnalysisNoteIT extends AbstractIntegrationTest {

    private static final String NOTE = "Ferritina baja: comentarlo en la próxima revisión";

    private String trainer;
    private String client;
    private Long clientId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "lucia", "lucia@mail.com", "lucia12345");
        client = login("lucia", "lucia12345");
    }

    @Test
    void internalNote_reachesTheTrainerButNeverTheClient() {
        ResponseEntity<Map<String, Object>> uploaded = upload(client);
        assertThat(uploaded.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long id = id(uploaded);

        ResponseEntity<Map<String, Object>> reviewed = patch("/api/analyses/" + id + "/review",
                Map.of("trainerInternalNote", NOTE), trainer);
        assertThat(reviewed.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(reviewed.getBody().get("trainerInternalNote")).isEqualTo(NOTE);

        // Trainer: detail, the client's list and the list of every client.
        assertThat(get("/api/analyses/" + id, trainer).getBody().get("trainerInternalNote")).isEqualTo(NOTE);
        assertThat(getList("/api/clients/" + clientId + "/analyses", trainer).getBody().get(0).get("trainerInternalNote"))
                .isEqualTo(NOTE);
        assertThat(getList("/api/analyses", trainer).getBody().get(0).get("trainerInternalNote")).isEqualTo(NOTE);

        // Client: neither the key nor the text, in the detail or in the list.
        ResponseEntity<String> mine = rest.exchange("/api/client/analyses/" + id, HttpMethod.GET, auth(client), String.class);
        assertThat(mine.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(mine.getBody()).doesNotContain("trainerInternalNote").doesNotContain("Ferritina");
        ResponseEntity<String> list = rest.exchange("/api/client/analyses", HttpMethod.GET, auth(client), String.class);
        assertThat(list.getBody()).contains("REVIEWED").doesNotContain("trainerInternalNote").doesNotContain("Ferritina");

        List<Map<String, Object>> mineAsList = getList("/api/client/analyses", client).getBody();
        assertThat(mineAsList).hasSize(1);
        assertThat(mineAsList.get(0)).doesNotContainKey("trainerInternalNote");
    }

    @Test
    void clientUploadResponse_hasNoNoteKey() {
        ResponseEntity<Map<String, Object>> uploaded = upload(client);
        assertThat(uploaded.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(uploaded.getBody()).doesNotContainKey("trainerInternalNote");
    }

    private ResponseEntity<Map<String, Object>> upload(String token) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.APPLICATION_PDF);
        body.add("file", new HttpEntity<>(new ByteArrayResource("%PDF-1.4 analitica".getBytes(StandardCharsets.ISO_8859_1)) {
            @Override
            public String getFilename() {
                return "analitica.pdf";
            }
        }, part));
        body.add("title", "Analítica de sangre");
        body.add("analysisDate", "2026-09-01");
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/client/analyses", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }
}
