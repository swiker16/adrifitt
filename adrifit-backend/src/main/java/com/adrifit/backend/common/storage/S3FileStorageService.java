package com.adrifit.backend.common.storage;

import com.adrifit.backend.common.exception.BusinessException;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.core.io.AbstractResource;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.HeadObjectResponse;
import software.amazon.awssdk.services.s3.model.S3Exception;

/**
 * Files in a private S3 bucket (Spring profile "s3", bucket in STORAGE_S3_BUCKET). Downloads still go
 * through the app, which checks who may see each file; the bucket is never public.
 */
@Service
@Profile("s3")
public class S3FileStorageService implements FileStorageService {

    private static final Logger log = LoggerFactory.getLogger(S3FileStorageService.class);

    private final S3Client s3;
    private final String bucket;

    public S3FileStorageService(S3Client s3, @Value("${adrifit.storage.s3.bucket:}") String bucket) {
        if (bucket == null || bucket.isBlank()) {
            throw new IllegalStateException("The 's3' profile needs the bucket name in STORAGE_S3_BUCKET");
        }
        this.s3 = s3;
        this.bucket = bucket.trim();
        // Fail at startup, not on the first upload, when the bucket or the permissions are wrong.
        try {
            s3.headBucket(b -> b.bucket(this.bucket));
        } catch (SdkException e) {
            throw new IllegalStateException("Cannot reach S3 bucket '" + this.bucket
                    + "' (check STORAGE_S3_BUCKET, the region, the endpoint and the credentials): " + e.getMessage(), e);
        }
    }

    @Override
    public void store(String key, InputStream stream, long size, String contentType) {
        try {
            s3.putObject(b -> b.bucket(bucket).key(check(key)).contentType(contentType).contentLength(size),
                    RequestBody.fromInputStream(stream, size));
        } catch (SdkException e) {
            log.error("Failed to store file with key={}", key, e);
            throw new BusinessException("No se pudo guardar el archivo. Inténtalo de nuevo.");
        }
    }

    @Override
    public InputStream load(String key) {
        return open(key, 0);
    }

    /**
     * Knows its length, so Spring answers range requests (206) for video seeking; a range only
     * downloads its own bytes from S3 (see {@link RangeInputStream}).
     */
    @Override
    public Resource loadResource(String key) {
        return new S3Resource(key, head(key));
    }

    @Override
    public void delete(String key) {
        try {
            s3.deleteObject(b -> b.bucket(bucket).key(check(key)));
        } catch (SdkException e) {
            log.warn("Failed to delete file with key={}", key, e);
        }
    }

    @Override
    public String providerName() {
        return "s3";
    }

    private HeadObjectResponse head(String key) {
        try {
            return s3.headObject(b -> b.bucket(bucket).key(check(key)));
        } catch (SdkException e) {
            throw readError(key, e);
        }
    }

    private InputStream open(String key, long from) {
        GetObjectRequest.Builder request = GetObjectRequest.builder().bucket(bucket).key(check(key));
        if (from > 0) {
            request.range("bytes=" + from + "-");
        }
        try {
            return s3.getObject(request.build());
        } catch (SdkException e) {
            throw readError(key, e);
        }
    }

    private RuntimeException readError(String key, SdkException e) {
        if (e instanceof S3Exception s3e && s3e.statusCode() == 404) {
            return new ResourceNotFoundException("No se ha encontrado el archivo");
        }
        log.error("Failed to read file with key={}", key, e);
        return new BusinessException("No se pudo leer el archivo. Inténtalo de nuevo.");
    }

    /** Keys are built by the app; this only refuses the odd ones a path would have refused too. */
    private static String check(String key) {
        if (key == null || key.isBlank() || key.startsWith("/") || key.contains("..") || key.contains("\\")) {
            throw new BusinessException("Archivo no válido");
        }
        return key;
    }

    private final class S3Resource extends AbstractResource {

        private final String key;
        private final HeadObjectResponse head;

        S3Resource(String key, HeadObjectResponse head) {
            this.key = key;
            this.head = head;
        }

        @Override
        public boolean exists() {
            return true;
        }

        @Override
        public long contentLength() {
            return head.contentLength();
        }

        @Override
        public long lastModified() throws IOException {
            if (head.lastModified() == null) {
                throw new FileNotFoundException(getDescription() + " has no last-modified date");
            }
            return head.lastModified().toEpochMilli();
        }

        @Override
        public String getFilename() {
            return key.substring(key.lastIndexOf('/') + 1);
        }

        @Override
        public String getDescription() {
            return "S3 object [" + key + "]";
        }

        @Override
        public InputStream getInputStream() {
            return new RangeInputStream(key, head.contentLength());
        }
    }

    /**
     * Opens the S3 object on the first read. Spring serves a range by skipping to its start and
     * reading from there, so the skips made before that first read become the start of a ranged GET
     * instead of downloading and discarding the bytes before it.
     */
    private final class RangeInputStream extends InputStream {

        private final String key;
        private final long length;
        private long position;
        private InputStream delegate;
        private boolean closed;

        RangeInputStream(String key, long length) {
            this.key = key;
            this.length = length;
        }

        @Override
        public long skip(long n) throws IOException {
            if (delegate != null) {
                return delegate.skip(n);
            }
            if (n <= 0) {
                return 0;
            }
            long skipped = Math.min(n, length - position);
            position += skipped;
            return skipped;
        }

        @Override
        public int read() throws IOException {
            InputStream in = delegate();
            return in == null ? -1 : in.read();
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            InputStream in = delegate();
            return in == null ? -1 : in.read(b, off, len);
        }

        @Override
        public void close() throws IOException {
            closed = true;
            if (delegate != null) {
                delegate.close();
            }
        }

        private InputStream delegate() throws IOException {
            if (closed) {
                throw new IOException("Stream closed");
            }
            if (delegate == null) {
                if (position >= length) {
                    return null;
                }
                try {
                    delegate = open(key, position);
                } catch (RuntimeException e) {
                    throw new IOException("Cannot read S3 object " + key, e);
                }
            }
            return delegate;
        }
    }
}
