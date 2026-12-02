package com.adrifit.backend.common.storage;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import org.junit.jupiter.api.Test;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;

class S3StorageConfigTest {

    private static final StaticCredentialsProvider KEYS =
            StaticCredentialsProvider.create(AwsBasicCredentials.create("key", "secret"));

    @Test
    void hetznerObjectStorage_endpointAndLocationAsRegion() {
        try (S3Client s3 = S3StorageConfig.builder("nbg1", "https://nbg1.your-objectstorage.com", false)
                .credentialsProvider(KEYS).build()) {
            var conf = s3.serviceClientConfiguration();
            assertThat(conf.endpointOverride()).contains(URI.create("https://nbg1.your-objectstorage.com"));
            assertThat(conf.region()).isEqualTo(Region.of("nbg1"));
        }
    }

    @Test
    void minio_bucketInThePath() {
        try (S3Client s3 = S3StorageConfig.builder("us-east-1", "http://minio:9000", true).credentialsProvider(KEYS).build()) {
            assertThat(s3.serviceClientConfiguration().endpointOverride()).contains(URI.create("http://minio:9000"));
            // Path style: the bucket goes after the host, not in front of it.
            assertThat(s3.utilities().getUrl(b -> b.bucket("adrifit").key("photos/1/a.jpg")).toString())
                    .isEqualTo("http://minio:9000/adrifit/photos/1/a.jpg");
        }
    }

    @Test
    void aws_noEndpoint() {
        try (S3Client s3 = S3StorageConfig.builder("eu-south-2", "", false).credentialsProvider(KEYS).build()) {
            assertThat(s3.serviceClientConfiguration().endpointOverride()).isEmpty();
            assertThat(s3.serviceClientConfiguration().region()).isEqualTo(Region.EU_SOUTH_2);
        }
    }
}
