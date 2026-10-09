package com.adrifit.backend.video;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.common.storage.FileStorageService;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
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
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/**
 * Screen 35: the trainer sends one of his demonstration videos to more clients without uploading it
 * again. Each client gets its own row pointing to the same file, which is only removed with its last row.
 */
class VideoShareIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Autowired
    private FileStorageService storage;

    private String trainer;
    private Long ana;
    private Long bob;
    private Long carl;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        ana = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        bob = createClient(trainer, "bob", "bob@mail.com", "bob12345");
        carl = createClient(trainer, "carl", "carl@mail.com", "carl12345");
    }

    @Test
    void sharesADemonstration_withoutUploadingItAgain_andSkipsWhoAlreadyHasIt() {
        byte[] bytes = video(3000);
        Long original = id(upload("/api/clients/" + ana + "/videos", bytes, "Sentadilla trasera", "Rodillas fuera", trainer));
        String key = storageKey(original);

        ResponseEntity<List<Map<String, Object>>> shared = share(original, List.of(bob, carl, ana, bob), trainer);
        assertThat(shared.getStatusCode()).isEqualTo(HttpStatus.OK);
        // Ana already has it and Bob is listed twice: two new copies.
        assertThat(shared.getBody()).extracting(v -> ((Number) v.get("clientId")).longValue()).containsExactlyInAnyOrder(bob, carl);
        assertThat(shared.getBody()).allSatisfy(v -> assertThat(v)
                .containsEntry("source", "TRAINER").containsEntry("exerciseName", "Sentadilla trasera")
                .containsEntry("note", "Rodillas fuera").containsEntry("durationSeconds", 42)
                .containsEntry("fileSize", 3000));
        assertThat(count("SELECT COUNT(*) FROM technique_videos WHERE storage_key = ?", key)).isEqualTo(3);
        assertThat(count("SELECT COUNT(*) FROM technique_videos")).isEqualTo(3);

        // Bob sees it as new in his list and plays the same file.
        String bobToken = login("bob", "bob12345");
        List<Map<String, Object>> mine = getList("/api/videos/me", bobToken).getBody();
        assertThat(mine).hasSize(1);
        assertThat(mine.get(0)).containsEntry("source", "TRAINER").containsEntry("unseen", true);
        Long bobCopy = ((Number) mine.get(0).get("id")).longValue();
        assertThat(stream(bobCopy, bobToken)).isEqualTo(bytes);

        // Sending it again to the same people creates nothing.
        assertThat(share(original, List.of(bob, carl), trainer).getBody()).isEmpty();
        assertThat(count("SELECT COUNT(*) FROM technique_videos")).isEqualTo(3);
    }

    @Test
    void theFileStaysWhileACopyUsesIt() {
        byte[] bytes = video(2000);
        Long original = id(upload("/api/clients/" + ana + "/videos", bytes, "Hip thrust", null, trainer));
        String key = storageKey(original);
        Long bobCopy = ((Number) share(original, List.of(bob, carl), trainer).getBody().stream()
                .filter(v -> ((Number) v.get("clientId")).longValue() == bob).findFirst().orElseThrow().get("id")).longValue();

        // Deleting the original keeps Bob's and Carl's copies playable.
        assertThat(delete("/api/videos/" + original, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(stream(bobCopy, login("bob", "bob12345"))).isEqualTo(bytes);
        assertThat(exists(key)).isTrue();

        // Deleting a client with a copy keeps it for the others.
        assertThat(delete("/api/clients/" + carl, trainer).getStatusCode().is2xxSuccessful()).isTrue();
        assertThat(exists(key)).isTrue();

        // The last copy takes the file with it.
        assertThat(delete("/api/videos/" + bobCopy, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(count("SELECT COUNT(*) FROM technique_videos")).isZero();
        assertThat(exists(key)).isFalse();
    }

    @Test
    void onlyTheTrainersOwnDemonstrations_toExistingClients() {
        String anaToken = login("ana", "ana12345");
        Long execution = id(upload("/api/videos/me", video(500), "Dominadas", null, anaToken));
        Long demo = id(upload("/api/clients/" + ana + "/videos", video(500), "Dominadas", null, trainer));

        // A client's execution is not a demonstration.
        assertThat(shareStatus(execution, List.of(bob), trainer)).isEqualTo(HttpStatus.CONFLICT);
        // A missing client: nothing is sent to anyone.
        assertThat(shareStatus(demo, List.of(bob, 999_999L), trainer)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM technique_videos WHERE client_id = ?", bob)).isZero();
        // At least one client.
        assertThat(shareStatus(demo, List.of(), trainer)).isEqualTo(HttpStatus.BAD_REQUEST);
        // Missing video, and clients can't do it.
        assertThat(shareStatus(999_999L, List.of(bob), trainer)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(shareStatus(demo, List.of(bob), anaToken)).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void eachTrainerOnlyInHisSpace() {
        String test = testTrainerToken();
        Long sandboxClient = createClient(test, "prueba1", "prueba1@mail.com", "secret123");
        Long sandboxDemo = id(upload("/api/clients/" + sandboxClient + "/videos", video(500), "Press banca", null, test));
        Long realDemo = id(upload("/api/clients/" + ana + "/videos", video(500), "Press banca", null, trainer));

        // Neither a video nor a client of the other space can be reached.
        assertThat(shareStatus(realDemo, List.of(sandboxClient), trainer)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(shareStatus(sandboxDemo, List.of(ana), trainer)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(shareStatus(realDemo, List.of(sandboxClient), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(shareStatus(sandboxDemo, List.of(bob), test)).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM technique_videos")).isEqualTo(2);

        // Inside the test space it works.
        Long sandboxOther = createClient(test, "prueba2", "prueba2@mail.com", "secret123");
        assertThat(share(sandboxDemo, List.of(sandboxOther), test).getBody()).hasSize(1);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    private ResponseEntity<List<Map<String, Object>>> share(Long videoId, List<Long> clientIds, String token) {
        return rest.exchange("/api/videos/" + videoId + "/share", HttpMethod.POST,
                entity(Map.of("clientIds", clientIds), token), LIST);
    }

    private HttpStatusCode shareStatus(Long videoId, List<Long> clientIds, String token) {
        return rest.exchange("/api/videos/" + videoId + "/share", HttpMethod.POST,
                entity(Map.of("clientIds", clientIds), token), String.class).getStatusCode();
    }

    private String storageKey(Long videoId) {
        return jdbc.queryForObject("SELECT storage_key FROM technique_videos WHERE id = ?", String.class, videoId);
    }

    private boolean exists(String key) {
        try (InputStream in = storage.load(key)) {
            return in != null;
        } catch (Exception e) {
            return false;
        }
    }

    private byte[] stream(Long videoId, String token) {
        Map<String, Object> link = get("/api/videos/" + videoId + "/link", token).getBody();
        ResponseEntity<byte[]> response = rest.getForEntity((String) link.get("url"), byte[].class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        return response.getBody();
    }

    private String testTrainerToken() {
        if (jdbc.queryForObject("SELECT COUNT(*) FROM users WHERE username = ?", Integer.class, TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }

    /** Minimal ISO base media header ("ftyp" box) followed by filler bytes. */
    private static byte[] video(int size) {
        byte[] bytes = new byte[size];
        byte[] head = "\0\0\0\u0018ftypisom".getBytes(StandardCharsets.ISO_8859_1);
        System.arraycopy(head, 0, bytes, 0, head.length);
        for (int i = head.length; i < size; i++) {
            bytes[i] = (byte) (i % 251);
        }
        return bytes;
    }

    private ResponseEntity<Map<String, Object>> upload(String url, byte[] bytes, String exercise, String note, String token) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.parseMediaType("video/mp4"));
        body.add("file", new HttpEntity<>(new ByteArrayResource(bytes) {
            @Override
            public String getFilename() {
                return "clip.mp4";
            }
        }, part));
        body.add("exerciseName", exercise);
        if (note != null) {
            body.add("note", note);
        }
        body.add("durationSeconds", "42");
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange(url, HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }
}
