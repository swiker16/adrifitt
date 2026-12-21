package com.adrifit.backend.common.storage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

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
    void s3CompatibleEndpointUsesItsRegionAndHost() {
        try (S3Client s3 = S3StorageConfig.builder("fsn1", "https://fsn1.your-objectstorage.com", false)
                .credentialsProvider(KEYS).build()) {
            assertThat(s3.serviceClientConfiguration().region()).isEqualTo(Region.of("fsn1"));
            assertThat(s3.serviceClientConfiguration().endpointOverride())
                    .contains(URI.create("https://fsn1.your-objectstorage.com"));
        }
    }

    @Test
    void withoutEndpointItIsPlainAws() {
        try (S3Client s3 = S3StorageConfig.builder("eu-west-1", "", false).credentialsProvider(KEYS).build()) {
            assertThat(s3.serviceClientConfiguration().region()).isEqualTo(Region.EU_WEST_1);
            assertThat(s3.serviceClientConfiguration().endpointOverride()).isEmpty();
        }
    }

    @Test
    void endpointWithoutRegionIsRefused() {
        assertThatThrownBy(() -> S3StorageConfig.builder("", "https://fsn1.your-objectstorage.com", false))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("STORAGE_S3_REGION");
    }
}
