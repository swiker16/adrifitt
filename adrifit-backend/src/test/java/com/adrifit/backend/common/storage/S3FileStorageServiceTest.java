package com.adrifit.backend.common.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.ResourceRegion;
import org.springframework.http.HttpRange;
import org.springframework.http.MediaType;
import org.springframework.http.converter.ResourceRegionHttpMessageConverter;
import org.springframework.mock.http.MockHttpOutputMessage;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.AbortableInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.DeleteObjectRequest;
import software.amazon.awssdk.services.s3.model.DeleteObjectResponse;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.HeadBucketRequest;
import software.amazon.awssdk.services.s3.model.HeadBucketResponse;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectResponse;
import software.amazon.awssdk.services.s3.model.S3Exception;

class S3FileStorageServiceTest {

    private final FakeS3 s3 = new FakeS3("uploads");
    private final S3FileStorageService storage = new S3FileStorageService(s3, "uploads");

    @Test
    void storesAndLoadsAFile() throws IOException {
        storage.store("photos/1/a.jpg", new ByteArrayInputStream(bytes(10)), 10, "image/jpeg");

        assertThat(s3.puts).singleElement().satisfies(put -> {
            assertThat(put.bucket()).isEqualTo("uploads");
            assertThat(put.contentType()).isEqualTo("image/jpeg");
            assertThat(put.contentLength()).isEqualTo(10);
        });
        try (InputStream in = storage.load("photos/1/a.jpg")) {
            assertThat(in.readAllBytes()).isEqualTo(bytes(10));
        }
        assertThat(storage.providerName()).isEqualTo("s3");
    }

    @Test
    void aMissingFileIsNotFound() {
        assertThatThrownBy(() -> storage.load("photos/1/none.jpg")).isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> storage.loadResource("photos/1/none.jpg")).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void aRangeOnlyDownloadsItsOwnBytes() throws IOException {
        byte[] video = bytes(1000);
        storage.store("videos/1/v.mp4", new ByteArrayInputStream(video), video.length, "video/mp4");

        Resource resource = storage.loadResource("videos/1/v.mp4");
        assertThat(resource.contentLength()).isEqualTo(1000);

        // What Spring does for "Range: bytes=600-699" on a ResponseEntity<Resource>.
        List<ResourceRegion> regions = HttpRange.toResourceRegions(HttpRange.parseRanges("bytes=600-699"), resource);
        MockHttpOutputMessage out = new MockHttpOutputMessage();
        new ResourceRegionHttpMessageConverter().write(regions.get(0), MediaType.parseMediaType("video/mp4"), out);

        assertThat(out.getBodyAsBytes()).isEqualTo(Arrays.copyOfRange(video, 600, 700));
        assertThat(s3.getRanges).containsExactly("bytes=600-");
    }

    @Test
    void theWholeResourceIsOneGetWithoutRange() throws IOException {
        storage.store("analyses/1/a.pdf", new ByteArrayInputStream(bytes(50)), 50, "application/pdf");

        try (InputStream in = storage.loadResource("analyses/1/a.pdf").getInputStream()) {
            assertThat(in.readAllBytes()).isEqualTo(bytes(50));
        }
        assertThat(s3.getRanges).containsExactly((String) null);
    }

    @Test
    void deletesAndIgnoresMissingFiles() {
        storage.store("photos/1/a.jpg", new ByteArrayInputStream(bytes(3)), 3, "image/jpeg");

        storage.delete("photos/1/a.jpg");
        storage.delete("photos/1/a.jpg");

        assertThat(s3.objects).isEmpty();
    }

    @Test
    void refusesKeysOutsideTheAppLayout() {
        assertThatThrownBy(() -> storage.load("../secret")).isInstanceOf(BusinessException.class);
        assertThatThrownBy(() -> storage.load("/photos/a.jpg")).isInstanceOf(BusinessException.class);
    }

    @Test
    void doesNotStartWithoutAReachableBucket() {
        assertThatThrownBy(() -> new S3FileStorageService(s3, " "))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("STORAGE_S3_BUCKET");
        assertThatThrownBy(() -> new S3FileStorageService(s3, "other"))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("'other'");
    }

    private static byte[] bytes(int n) {
        byte[] b = new byte[n];
        for (int i = 0; i < n; i++) b[i] = (byte) (i * 7);
        return b;
    }

    /** In-memory bucket implementing the calls the service makes. */
    private static final class FakeS3 implements S3Client {

        private final String bucket;
        final Map<String, byte[]> objects = new HashMap<>();
        final Map<String, String> types = new HashMap<>();
        final List<PutObjectRequest> puts = new ArrayList<>();
        final List<String> getRanges = new ArrayList<>();

        FakeS3(String bucket) {
            this.bucket = bucket;
        }

        @Override
        public HeadBucketResponse headBucket(HeadBucketRequest request) {
            if (!bucket.equals(request.bucket())) {
                throw NoSuchBucketException.builder().statusCode(404).message("no bucket").build();
            }
            return HeadBucketResponse.builder().build();
        }

        @Override
        public PutObjectResponse putObject(PutObjectRequest request, RequestBody body) {
            puts.add(request);
            try (InputStream in = body.contentStreamProvider().newStream()) {
                objects.put(request.key(), in.readAllBytes());
            } catch (IOException e) {
                throw new UncheckedIOException(e);
            }
            types.put(request.key(), request.contentType());
            return PutObjectResponse.builder().build();
        }

        @Override
        public HeadObjectResponse headObject(HeadObjectRequest request) {
            byte[] data = objects.get(request.key());
            if (data == null) {
                throw S3Exception.builder().statusCode(404).message("not found").build();
            }
            return HeadObjectResponse.builder().contentLength((long) data.length)
                    .contentType(types.get(request.key())).lastModified(Instant.EPOCH).build();
        }

        @Override
        public ResponseInputStream<GetObjectResponse> getObject(GetObjectRequest request) {
            byte[] data = objects.get(request.key());
            if (data == null) {
                throw NoSuchKeyException.builder().statusCode(404).message("no key").build();
            }
            getRanges.add(request.range());
            int from = request.range() == null ? 0 : Integer.parseInt(request.range().replaceAll("bytes=(\\d+)-", "$1"));
            byte[] part = Arrays.copyOfRange(data, from, data.length);
            return new ResponseInputStream<>(GetObjectResponse.builder().contentLength((long) part.length).build(),
                    AbortableInputStream.create(new ByteArrayInputStream(part)));
        }

        @Override
        public DeleteObjectResponse deleteObject(DeleteObjectRequest request) {
            objects.remove(request.key());
            return DeleteObjectResponse.builder().build();
        }

        @Override
        public String serviceName() {
            return "s3";
        }

        @Override
        public void close() {
        }
    }
}
