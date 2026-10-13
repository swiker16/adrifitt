package com.adrifit.backend.common.storage;

import com.adrifit.backend.common.exception.BusinessException;
import java.io.IOException;
import java.io.InputStream;
import org.springframework.web.multipart.MultipartFile;

/** Uploaded images (progress photos, recipe photos): JPG, PNG or WEBP, by the file signature. */
public final class ImageFiles {

    private ImageFiles() {
    }

    /**
     * Content type of the uploaded image. Trusts the file signature, not the declared content type.
     * @throws BusinessException empty, larger than {@code maxBytes} or not a supported image
     */
    public static String detectType(MultipartFile file, long maxBytes) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("Selecciona una imagen");
        }
        if (file.getSize() > maxBytes) {
            throw new BusinessException("La imagen no puede superar los " + (maxBytes / (1024 * 1024)) + " MB");
        }
        byte[] head = new byte[12];
        try (InputStream in = file.getInputStream()) {
            int read = in.readNBytes(head, 0, head.length);
            if (read < 12) {
                throw new BusinessException("El archivo no es una imagen válida");
            }
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer la imagen");
        }
        if ((head[0] & 0xFF) == 0xFF && (head[1] & 0xFF) == 0xD8 && (head[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if ((head[0] & 0xFF) == 0x89 && head[1] == 'P' && head[2] == 'N' && head[3] == 'G') {
            return "image/png";
        }
        if (head[0] == 'R' && head[1] == 'I' && head[2] == 'F' && head[3] == 'F'
                && head[8] == 'W' && head[9] == 'E' && head[10] == 'B' && head[11] == 'P') {
            return "image/webp";
        }
        throw new BusinessException("Formato no soportado. Usa JPG, PNG o WEBP");
    }

    /** File extension for a type returned by {@link #detectType}. */
    public static String extension(String contentType) {
        return switch (contentType) {
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            default -> ".jpg";
        };
    }
}
