package com.adrifit.backend.common.storage;

import java.net.URI;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3ClientBuilder;

/**
 * S3 client for {@link S3FileStorageService}. Credentials come from the AWS default chain: on EC2 the
 * instance role, elsewhere the AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY variables or ~/.aws. No access
 * keys in the app configuration.
 *
 * <p>With STORAGE_S3_ENDPOINT the same client talks to an S3-compatible service instead of AWS (Hetzner
 * Object Storage: {@code https://fsn1.your-objectstorage.com}, region {@code fsn1}). Those services don't
 * accept the checksums the AWS SDK adds to every request since 2.30, so there they are only sent when
 * an operation requires them.
 */
@Configuration
@Profile("s3")
public class S3StorageConfig {

    @Bean(destroyMethod = "close")
    public S3Client s3Client(@Value("${adrifit.storage.s3.region:}") String region,
                             @Value("${adrifit.storage.s3.endpoint:}") String endpoint,
                             @Value("${adrifit.storage.s3.path-style:false}") boolean pathStyle) {
        return builder(region, endpoint, pathStyle).build();
    }

    static S3ClientBuilder builder(String region, String endpoint, boolean pathStyle) {
        S3ClientBuilder builder = S3Client.builder();
        if (region != null && !region.isBlank()) {
            builder.region(Region.of(region.trim()));
        }
        if (endpoint != null && !endpoint.isBlank()) {
            if (region == null || region.isBlank()) {
                throw new IllegalStateException(
                        "STORAGE_S3_ENDPOINT needs STORAGE_S3_REGION too (e.g. fsn1 for Hetzner Falkenstein)");
            }
            builder.endpointOverride(URI.create(endpoint.trim()))
                    .forcePathStyle(pathStyle)
                    .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                    .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED);
        }
        return builder;
    }
}
