package com.adrifit.backend.video;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.adrifit.backend.video.service.VideoLinkSigner;
import java.util.HashMap;
import java.util.LinkedHashMap;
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

/** Demonstration videos: trainer uploads one per exercise, every routine with it shows it, clients play it. */
class ExerciseVideoIT extends AbstractIntegrationTest {

    @Autowired
    private VideoLinkSigner signer;

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        jdbc.execute("DELETE FROM exercise_videos");
    }

    @Test
    void trainerUploadsADemo_routinesShowIt_andTheClientPlaysIt() {
        ResponseEntity<Map<String, Object>> uploaded = upload("Press banca", mp4(1), 42);
        assertThat(uploaded.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Long videoId = id(uploaded);
        assertThat(uploaded.getBody()).containsEntry("exerciseName", "Press banca").containsEntry("durationSeconds", 42);
        assertThat(getList("/api/exercise-videos", trainer).getBody()).hasSize(1);

        // Same exercise written differently (case, accents, spaces): matched. Another one: no video.
        Long workoutId = id(post("/api/workouts", workout(exercise("  press   BANCA ", 0), exercise("Remo", 1)), trainer));
        List<Map<String, Object>> exercises = list(get("/api/workouts/" + workoutId, trainer).getBody(), "exercises");
        assertThat(exercises.get(0).get("demoVideo")).isEqualTo(Map.of("id", videoId.intValue(), "durationSeconds", 42));
        assertThat(exercises.get(1).get("demoVideo")).isNull();

        // Client with the routine: sees it in his routine and while logging, and can play it.
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        Map<String, Object> mine = get("/api/workouts/me", client).getBody();
        @SuppressWarnings("unchecked")
        Map<String, Object> workout = (Map<String, Object>) mine.get("workout");
        assertThat(list(workout, "exercises").get(0).get("demoVideo")).isNotNull();
        Map<String, Object> template = get("/api/workout-logs/me/template?dayNumber=1", client).getBody();
        assertThat(list(template, "exercises").get(0).get("demoVideo")).isNotNull();

        Map<String, Object> link = get("/api/exercise-videos/" + videoId + "/link", client).getBody();
        String url = (String) link.get("url");
        assertThat(url).startsWith("/api/exercise-videos/" + videoId + "/stream?exp=").contains("ngsw-bypass=true");
        ResponseEntity<byte[]> stream = rest.exchange(url, HttpMethod.GET, HttpEntity.EMPTY, byte[].class);
        assertThat(stream.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(stream.getBody()).isEqualTo(mp4(1));
        assertThat(stream.getHeaders().getCacheControl()).contains("no-store");
        // Range requests (seeking in the player).
        HttpHeaders range = new HttpHeaders();
        range.set(HttpHeaders.RANGE, "bytes=0-3");
        assertThat(rest.exchange(url, HttpMethod.GET, new HttpEntity<>(range), byte[].class).getStatusCode())
                .isEqualTo(HttpStatus.PARTIAL_CONTENT);

        // A tampered signature, or a technique-video signature for the same id, doesn't open it.
        assertThat(rest.exchange(url.replace("sig=", "sig=x"), HttpMethod.GET, HttpEntity.EMPTY, byte[].class).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        long exp = signer.expiry().getEpochSecond();
        String techniqueSig = signer.sign(videoId, exp);
        assertThat(rest.exchange("/api/exercise-videos/" + videoId + "/stream?exp=" + exp + "&sig=" + techniqueSig,
                HttpMethod.GET, HttpEntity.EMPTY, byte[].class).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void clientsOnlyOpenVideosOfTheirRoutine_andOnlyTrainersManageThem() {
        Long benchVideo = id(upload("Press banca", mp4(1), null));
        Long squatVideo = id(upload("Sentadilla", mp4(2), null));
        Long workoutId = id(post("/api/workouts", workout(exercise("Press banca", 0)), trainer));
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "secret123");
        String client = login("ana", "secret123");

        // No routine yet: nothing.
        assertThat(get("/api/exercise-videos/" + benchVideo + "/link", client).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        post("/api/workouts/clients/" + clientId + "/assign", Map.of("workoutId", workoutId), trainer);
        assertThat(get("/api/exercise-videos/" + benchVideo + "/link", client).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(get("/api/exercise-videos/" + squatVideo + "/link", client).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        assertThat(get("/api/exercise-videos", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(delete("/api/exercise-videos/" + benchVideo, client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(uploadAs(client, "Press banca", mp4(3)).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void uploadingAgainReplacesTheVideo_deletingRemovesTheButton_andBadFilesAreRefused() {
        Long first = id(upload("Press banca", mp4(1), 30));
        String firstKey = jdbc.queryForObject("SELECT storage_key FROM exercise_videos WHERE id = ?", String.class, first);
        ResponseEntity<Map<String, Object>> again = upload("press banca", mp4(2), 50);
        assertThat(again.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(id(again)).isEqualTo(first);
        assertThat(again.getBody()).containsEntry("durationSeconds", 50).containsEntry("exerciseName", "press banca");
        assertThat(count("SELECT COUNT(*) FROM exercise_videos")).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT storage_key FROM exercise_videos WHERE id = ?", String.class, first)).isNotEqualTo(firstKey);
        assertThat(new java.io.File("target/test-uploads/" + firstKey)).doesNotExist();

        Long workoutId = id(post("/api/workouts", workout(exercise("Press banca", 0)), trainer));
        assertThat(delete("/api/exercise-videos/" + first, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(list(get("/api/workouts/" + workoutId, trainer).getBody(), "exercises").get(0).get("demoVideo")).isNull();

        assertThat(upload("Press banca", "no es un vídeo".getBytes(), null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(upload("   ", mp4(1), null).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private ResponseEntity<Map<String, Object>> upload(String exercise, byte[] content, Integer seconds) {
        return uploadAs(trainer, exercise, content, seconds);
    }

    private ResponseEntity<Map<String, Object>> uploadAs(String token, String exercise, byte[] content) {
        return uploadAs(token, exercise, content, null);
    }

    private ResponseEntity<Map<String, Object>> uploadAs(String token, String exercise, byte[] content, Integer seconds) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.parseMediaType("video/mp4"));
        body.add("file", new HttpEntity<>(new ByteArrayResource(content) {
            @Override
            public String getFilename() {
                return "demo.mp4";
            }
        }, part));
        body.add("exerciseName", exercise);
        if (seconds != null) {
            body.add("durationSeconds", String.valueOf(seconds));
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/exercise-videos", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    /** Smallest thing that passes the MP4 signature check ("....ftypisom"), different per seed. */
    private static byte[] mp4(int seed) {
        byte[] b = new byte[64];
        b[3] = 0x20;
        b[4] = 'f';
        b[5] = 't';
        b[6] = 'y';
        b[7] = 'p';
        b[8] = 'i';
        b[9] = 's';
        b[10] = 'o';
        b[11] = 'm';
        for (int i = 12; i < b.length; i++) {
            b[i] = (byte) (seed + i);
        }
        return b;
    }

    private static Map<String, Object> exercise(String name, int order) {
        Map<String, Object> e = new HashMap<>();
        e.put("exerciseName", name);
        e.put("orderIndex", order);
        e.put("dayNumber", 1);
        e.put("dayName", "Torso");
        Map<String, Object> block = new LinkedHashMap<>();
        block.put("type", "NORMAL");
        block.put("sets", 3);
        block.put("reps", "10");
        e.put("blocks", List.of(block));
        return e;
    }

    @SafeVarargs
    private static Map<String, Object> workout(Map<String, Object>... exercises) {
        return Map.of("name", "Torso", "daysPerWeek", 1, "exercises", List.of(exercises));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> list(Map<String, Object> map, String key) {
        return (List<Map<String, Object>>) map.get(key);
    }
}
