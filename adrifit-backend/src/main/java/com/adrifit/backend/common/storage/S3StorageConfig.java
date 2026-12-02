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
 * S3 client for {@link S3FileStorageService}.
 * <ul>
 *   <li>AWS: credentials and, unless STORAGE_S3_REGION is set, the region come from the AWS default
 *       chain (on EC2 the instance role, elsewhere AWS_* variables or ~/.aws).</li>
 *   <li>S3-compatible storage (Hetzner Object Storage, MinIO…): STORAGE_S3_ENDPOINT, e.g.
 *       {@code https://nbg1.your-objectstorage.com}, with the location as region ({@code nbg1}) and the
 *       keys in AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY.</li>
 * </ul>
 * No access keys in the app configuration either way.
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
            builder.endpointOverride(URI.create(endpoint.trim()))
                    // Bucket in the path (MinIO) instead of the host name (Hetzner, AWS).
                    .forcePathStyle(pathStyle)
                    // The SDK adds CRC checksums to every upload and download by default; not every
                    // S3-compatible service accepts them, so only when the operation requires one.
                    .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                    .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED);
        }
        return builder;
    }
}
