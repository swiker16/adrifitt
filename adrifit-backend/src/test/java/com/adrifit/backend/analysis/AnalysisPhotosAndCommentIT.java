package com.adrifit.backend.analysis;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.lowagie.text.pdf.PdfReader;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;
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

/**
 * Screen 43 (client's "Analíticas"): a blood test can be sent as photos of the paper sheets (joined into
 * one PDF on the server) and the trainer's review can carry a comment the client reads (the internal
 * note stays for the trainer only).
 */
class AnalysisPhotosAndCommentIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas-43";
    private static final String TEST_PASSWORD = "pruebas-4343";

    private String trainer;
    private String client;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
        createClient(trainer, "marta", "marta@mail.com", "marta12345");
        client = login("marta", "marta12345");
    }

    @Test
    void photos_areJoinedIntoOnePdfInTheirOrder() throws IOException {
        ResponseEntity<Map<String, Object>> res = upload(client, List.of(
                part("photos", "hoja1.jpg", MediaType.IMAGE_JPEG, image("jpg", 600, 800)),
                part("photos", "hoja2.png", MediaType.IMAGE_PNG, image("png", 900, 500)),
                part("photos", "hoja3.jpg", MediaType.IMAGE_JPEG, image("jpg", 600, 800))));
        assertThat(res.getStatusCode()).as(String.valueOf(res.getBody())).isEqualTo(HttpStatus.CREATED);
        Map<String, Object> body = res.getBody();
        assertThat(body.get("photoCount")).isEqualTo(3);
        assertThat(body.get("contentType")).isEqualTo("application/pdf");
        assertThat((String) body.get("originalFileName")).endsWith(".pdf");
        Long id = id(res);

        byte[] pdf = rest.exchange("/api/client/analyses/" + id + "/content", HttpMethod.GET, auth(client), byte[].class).getBody();
        assertThat(new String(pdf, 0, 4, StandardCharsets.ISO_8859_1)).isEqualTo("%PDF");
        assertThat(((Number) body.get("fileSize")).longValue()).isEqualTo(pdf.length);
        PdfReader reader = new PdfReader(pdf);
        try {
            assertThat(reader.getNumberOfPages()).isEqualTo(3);
            // Page 2 is the landscape photo: the page lies down too.
            assertThat(reader.getPageSizeWithRotation(1).getWidth()).isLessThan(reader.getPageSizeWithRotation(1).getHeight());
            assertThat(reader.getPageSizeWithRotation(2).getWidth()).isGreaterThan(reader.getPageSizeWithRotation(2).getHeight());
        } finally {
            reader.close();
        }

        // The trainer gets the same PDF and sees how many photos it has.
        assertThat(get("/api/analyses/" + id, trainer).getBody().get("photoCount")).isEqualTo(3);
        assertThat(rest.exchange("/api/analyses/" + id + "/content", HttpMethod.GET, auth(trainer), byte[].class).getBody())
                .isEqualTo(pdf);
        // An uploaded PDF has no photo count.
        ResponseEntity<Map<String, Object>> asPdf = upload(client, List.of(pdfPart()));
        assertThat(asPdf.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(asPdf.getBody().get("photoCount")).isNull();
    }

    @Test
    void wrongPhotos_areRejectedWithoutStoringAnything() throws IOException {
        // BusinessException (409) with the message the screen shows, like the checks of an uploaded PDF.
        byte[] jpg = image("jpg", 300, 400);

        ResponseEntity<Map<String, Object>> notImage = upload(client, List.of(
                part("photos", "hoja1.jpg", MediaType.IMAGE_JPEG, jpg),
                part("photos", "hoja2.jpg", MediaType.IMAGE_JPEG, "no soy una foto".getBytes(StandardCharsets.UTF_8))));
        assertThat(notImage.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) notImage.getBody().get("message")).contains("La foto 2");

        List<Part> eleven = new java.util.ArrayList<>();
        for (int i = 0; i < 11; i++) eleven.add(part("photos", "h" + i + ".jpg", MediaType.IMAGE_JPEG, jpg));
        ResponseEntity<Map<String, Object>> tooMany = upload(client, eleven);
        assertThat(tooMany.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) tooMany.getBody().get("message")).contains("10 fotos");

        ResponseEntity<Map<String, Object>> both = upload(client, List.of(
                pdfPart(), part("photos", "hoja1.jpg", MediaType.IMAGE_JPEG, jpg)));
        assertThat(both.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);

        // A PNG whose header says it is enormous is not decoded.
        byte[] png = image("png", 10, 10);
        png[16] = 0x00; png[17] = 0x01; png[18] = 0x00; png[19] = 0x00; // width 65536
        ResponseEntity<Map<String, Object>> huge = upload(client, List.of(part("photos", "x.png", MediaType.IMAGE_PNG, png)));
        assertThat(huge.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) huge.getBody().get("message")).contains("demasiado grande");

        assertThat(count("SELECT COUNT(*) FROM client_analyses")).isZero();
    }

    @Test
    void trainerComment_isSeenByTheClient_andTheInternalNoteIsNot() {
        Long id = id(upload(client, List.of(pdfPart())));

        ResponseEntity<Map<String, Object>> reviewed = patch("/api/analyses/" + id + "/review", Map.of(
                "trainerInternalNote", "Revisar ferritina en 3 meses",
                "trainerComment", "  Vitamina D algo baja: te he añadido un suplemento.  "), trainer);
        assertThat(reviewed.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(reviewed.getBody().get("trainerComment")).isEqualTo("Vitamina D algo baja: te he añadido un suplemento.");

        Map<String, Object> mine = getList("/api/client/analyses", client).getBody().get(0);
        assertThat(mine.get("status")).isEqualTo("REVIEWED");
        assertThat(mine.get("trainerComment")).isEqualTo("Vitamina D algo baja: te he añadido un suplemento.");
        assertThat(mine).doesNotContainKey("trainerInternalNote");
        assertThat(get("/api/client/analyses/" + id, client).getBody().get("trainerComment"))
                .isEqualTo("Vitamina D algo baja: te he añadido un suplemento.");

        // Reviewing again without the comment keeps it; an empty one removes it.
        patch("/api/analyses/" + id + "/review", Map.of("trainerInternalNote", "Otra nota"), trainer);
        assertThat(get("/api/client/analyses/" + id, client).getBody().get("trainerComment")).isNotNull();
        patch("/api/analyses/" + id + "/review", Map.of("trainerComment", " "), trainer);
        assertThat(get("/api/client/analyses/" + id, client).getBody().get("trainerComment")).isNull();

        // Too long.
        ResponseEntity<Map<String, Object>> tooLong = patch("/api/analyses/" + id + "/review",
                Map.of("trainerComment", "x".repeat(2001)), trainer);
        assertThat(tooLong.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);

        // The client cannot review.
        assertThat(patch("/api/analyses/" + id + "/review", Map.of("trainerComment", "yo"), client).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void trainerOfTheTestSpace_cannotCommentARealClientsAnalysis() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas43@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String test = login(TEST_TRAINER, TEST_PASSWORD);
        Long id = id(upload(client, List.of(pdfPart())));

        assertThat(patch("/api/analyses/" + id + "/review", Map.of("trainerComment", "Desde pruebas"), test).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM client_analyses WHERE id = ? AND trainer_comment IS NULL AND status = 'UPLOADED'", id))
                .isEqualTo(1);
        assertThat(get("/api/client/analyses/" + id, client).getBody().get("trainerComment")).isNull();
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private static byte[] image(String format, int w, int h) throws IOException {
        BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    private record Part(String name, String filename, MediaType type, byte[] bytes) {
    }

    private static Part part(String name, String filename, MediaType type, byte[] bytes) {
        return new Part(name, filename, type, bytes);
    }

    private static Part pdfPart() {
        return part("file", "analitica.pdf", MediaType.APPLICATION_PDF, "%PDF-1.4 analitica".getBytes(StandardCharsets.ISO_8859_1));
    }

    private ResponseEntity<Map<String, Object>> upload(String token, List<Part> parts) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        for (Part p : parts) {
            HttpHeaders partHeaders = new HttpHeaders();
            partHeaders.setContentType(p.type());
            String filename = p.filename();
            body.add(p.name(), new HttpEntity<>(new ByteArrayResource(p.bytes()) {
                @Override
                public String getFilename() {
                    return filename;
                }
            }, partHeaders));
        }
        body.add("title", "Hormonal completa");
        body.add("analysisDate", "2026-07-04");
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/client/analyses", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }
}
