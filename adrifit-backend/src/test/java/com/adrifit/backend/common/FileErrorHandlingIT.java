package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.io.IOException;
import java.io.InputStream;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.AbstractResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * A file endpoint (image/png) failing while it writes the body used to break the error handler
 * ("No converter for ApiError with preset Content-Type 'image/png'"): the error must come back as JSON.
 */
@Import(FileErrorHandlingIT.FailingFileController.class)
class FileErrorHandlingIT extends AbstractIntegrationTest {

    @TestConfiguration
    @RestController
    static class FailingFileController {

        @GetMapping("/api/test-support/broken-image")
        ResponseEntity<Resource> brokenImage() {
            Resource broken = new AbstractResource() {
                @Override
                public String getDescription() {
                    return "broken image";
                }

                @Override
                public InputStream getInputStream() throws IOException {
                    throw new IOException("disk read failed");
                }
            };
            return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG).body(broken);
        }
    }

    @Test
    void errorWhileSendingAFileIsReportedAsJson() {
        ResponseEntity<String> response = rest.exchange("/api/test-support/broken-image", HttpMethod.GET,
                auth(trainerToken()), String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(response.getHeaders().getContentType()).isNotNull();
        assertThat(response.getHeaders().getContentType().isCompatibleWith(MediaType.APPLICATION_JSON)).isTrue();
        assertThat(response.getBody()).contains("error inesperado");
    }
}
