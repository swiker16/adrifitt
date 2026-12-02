package com.adrifit.backend.report;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.report.upload.ReportPhotoUploadService;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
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
 * Check-in photos uploaded in the background (POST /api/reports/uploads) while the client fills in the
 * rest: sending the check-in only carries their ids and reuses the same files.
 */
class ReportPhotoUploadsIT extends AbstractIntegrationTest {

    @Autowired
    private ReportPhotoUploadService uploads;

    @Autowired
    private FileStorageService storage;

    private String trainer;
    private String client;
    private Long clientId;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        clientId = createClient(trainer, "marta", "marta@mail.com", "marta12345", "Básica");
        client = login("marta", "marta12345");
    }

    @Test
    void photosUploadedFirst_thenTheCheckInOnlySendsTheirIds_andReusesTheFiles() {
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            ResponseEntity<Map<String, Object>> up = upload(client);
            assertThat(up.getStatusCode()).as(String.valueOf(up.getBody())).isEqualTo(HttpStatus.CREATED);
            ids.add(((Number) up.getBody().get("id")).longValue());
        }
        List<String> keys = ids.stream().map(id -> jdbc.queryForObject(
                "SELECT storage_key FROM report_photo_uploads WHERE id = ?", String.class, id)).toList();

        // A photo taken again: the old upload goes, file included.
        Long retaken = ((Number) upload(client).getBody().get("id")).longValue();
        String retakenKey = jdbc.queryForObject("SELECT storage_key FROM report_photo_uploads WHERE id = ?", String.class, retaken);
        assertThat(delete("/api/reports/uploads/" + retaken, client).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads WHERE id = ?", retaken)).isZero();
        assertThatThrownBy(() -> storage.load(retakenKey).close()).isNotNull();

        // Four uploaded + one sent with the check-in (the poses follow that order).
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("weight", "64.5");
        ids.forEach(id -> body.add("uploads", String.valueOf(id)));
        body.add("files", pngPart("libre.png"));
        List.of("FRONT", "SIDE_RIGHT", "SIDE_LEFT", "BACK", "OTHER").forEach(p -> body.add("poses", p));
        ResponseEntity<Map<String, Object>> created = send(body, client);
        assertThat(created.getStatusCode()).as(String.valueOf(created.getBody())).isEqualTo(HttpStatus.CREATED);

        Long reportId = id(created);
        assertThat(jdbc.queryForList("SELECT pose FROM progress_photos WHERE report_id = ? ORDER BY id", String.class, reportId))
                .containsExactly("FRONT", "SIDE_RIGHT", "SIDE_LEFT", "BACK", "OTHER");
        assertThat(jdbc.queryForList("SELECT storage_key FROM progress_photos WHERE report_id = ? ORDER BY id", String.class, reportId)
                .subList(0, 4)).containsExactlyElementsOf(keys);
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads WHERE client_id = ?", clientId)).isZero();
        // The trainer opens the photo as any other.
        Long photoId = jdbc.queryForObject("SELECT id FROM progress_photos WHERE report_id = ? ORDER BY id LIMIT 1", Long.class, reportId);
        assertThat(rest.exchange("/api/photos/" + photoId + "/content", HttpMethod.GET, auth(trainer), byte[].class).getBody())
                .isEqualTo(png());

        // An id already used (or cleaned up) is a 404, and nothing is saved: the app sends that photo again.
        MultiValueMap<String, Object> again = new LinkedMultiValueMap<>();
        again.add("weight", "64");
        ids.forEach(id -> again.add("uploads", String.valueOf(id)));
        again.add("files", pngPart("x.png"));
        long reports = count("SELECT COUNT(*) FROM weekly_reports");
        assertThat(send(again, client).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM weekly_reports")).isEqualTo(reports);
    }

    @Test
    void onlyTheClientWhoUploadedItCanUseOrRemoveIt_andTheTrainerCannotUpload() {
        Long mine = ((Number) upload(client).getBody().get("id")).longValue();
        createClient(trainer, "pablo", "pablo@mail.com", "pablo12345", "Básica");
        String other = login("pablo", "pablo12345");

        assertThat(delete("/api/reports/uploads/" + mine, other).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("weight", "70");
        body.add("uploads", String.valueOf(mine));
        for (int i = 0; i < 4; i++) body.add("files", pngPart("p" + i + ".png"));
        assertThat(send(body, other).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads WHERE id = ?", mine)).isEqualTo(1);

        assertThat(upload(trainer).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        // Not an image: rejected before anything is stored.
        MultiValueMap<String, Object> text = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.IMAGE_JPEG);
        text.add("file", new HttpEntity<>(named("nota.jpg", "hola".getBytes()), part));
        assertThat(multipart("/api/reports/uploads", text, client).getStatusCode().is4xxClientError()).isTrue();
    }

    @Test
    void aBodyInTheWrongFormat_is415_notAServerError() {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(client);
        headers.setContentType(MediaType.APPLICATION_FORM_URLENCODED);
        ResponseEntity<Map<String, Object>> r = rest.exchange("/api/reports", HttpMethod.POST, new HttpEntity<>("weight=70", headers), MAP);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        assertThat(String.valueOf(r.getBody())).contains("formato");
    }

    @Test
    void uploadsNeverSent_areDeletedAfter24Hours_andWithTheClient() {
        Long old = ((Number) upload(client).getBody().get("id")).longValue();
        Long recent = ((Number) upload(client).getBody().get("id")).longValue();
        String oldKey = jdbc.queryForObject("SELECT storage_key FROM report_photo_uploads WHERE id = ?", String.class, old);
        jdbc.update("UPDATE report_photo_uploads SET created_at = created_at - INTERVAL '25' HOUR WHERE id = ?", old);

        uploads.cleanUp();
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads WHERE id = ?", old)).isZero();
        assertThatThrownBy(() -> storage.load(oldKey).close()).isNotNull();
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads WHERE id = ?", recent)).isEqualTo(1);

        assertThat(delete("/api/clients/" + clientId, trainer).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(count("SELECT COUNT(*) FROM report_photo_uploads")).isZero();
    }

    private ResponseEntity<Map<String, Object>> upload(String token) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        body.add("file", pngPart("foto.png"));
        return multipart("/api/reports/uploads", body, token);
    }

    private ResponseEntity<Map<String, Object>> send(MultiValueMap<String, Object> body, String token) {
        return multipart("/api/reports", body, token);
    }

    private ResponseEntity<Map<String, Object>> multipart(String url, MultiValueMap<String, Object> body, String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    private static HttpEntity<ByteArrayResource> pngPart(String name) {
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.IMAGE_PNG);
        return new HttpEntity<>(named(name, png()), part);
    }

    private static ByteArrayResource named(String name, byte[] bytes) {
        return new ByteArrayResource(bytes) {
            @Override
            public String getFilename() {
                return name;
            }
        };
    }
}
