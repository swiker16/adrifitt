package com.adrifit.backend.common.storage;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3ClientBuilder;

/**
 * S3 client for {@link S3FileStorageService}. Credentials and, unless STORAGE_S3_REGION is set, the
 * region come from the AWS default chain: on EC2 the instance role, elsewhere AWS_* variables or
 * ~/.aws. No access keys in the app configuration.
 */
@Configuration
@Profile("s3")
public class S3StorageConfig {

    @Bean(destroyMethod = "close")
    public S3Client s3Client(@Value("${adrifit.storage.s3.region:}") String region) {
        S3ClientBuilder builder = S3Client.builder();
        if (!region.isBlank()) {
            builder.region(Region.of(region.trim()));
        }
        return builder.build();
    }
}
