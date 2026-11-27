package com.adrifit.backend.video.service;

import com.adrifit.backend.common.exception.BusinessException;
import java.io.IOException;
import java.io.InputStream;
import org.springframework.web.multipart.MultipartFile;

/** Checks of an uploaded video, shared by technique videos and exercise demonstrations. */
public final class VideoFiles {

    private VideoFiles() {
    }

    /**
     * Content type from the file signature (MP4 / MOV / WEBM), not from what the browser says.
     *
     * @throws BusinessException empty, larger than {@code maxBytes} or not a supported video
     */
    public static String detectType(MultipartFile file, long maxBytes) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("Selecciona un vídeo");
        }
        if (file.getSize() > maxBytes) {
            throw new BusinessException("El vídeo no puede superar los " + (maxBytes / 1024 / 1024)
                    + " MB. Graba un clip más corto (unos 30-60 segundos).");
        }
        byte[] head = new byte[12];
        try (InputStream in = file.getInputStream()) {
            if (in.readNBytes(head, 0, head.length) < 12) {
                throw new BusinessException("El archivo no es un vídeo válido");
            }
        } catch (IOException e) {
            throw new BusinessException("No se pudo leer el vídeo");
        }
        if (head[4] == 'f' && head[5] == 't' && head[6] == 'y' && head[7] == 'p') {
            return head[8] == 'q' && head[9] == 't' ? "video/quicktime" : "video/mp4";
        }
        if ((head[0] & 0xFF) == 0x1A && (head[1] & 0xFF) == 0x45 && (head[2] & 0xFF) == 0xDF && (head[3] & 0xFF) == 0xA3) {
            return "video/webm";
        }
        throw new BusinessException("Formato no soportado. Usa MP4, MOV (iPhone) o WEBM");
    }

    public static String extension(String contentType) {
        return switch (contentType) {
            case "video/quicktime" -> ".mov";
            case "video/webm" -> ".webm";
            default -> ".mp4";
        };
    }
}
