package com.adrifit.backend.analysis.service;

import com.adrifit.backend.common.exception.BusinessException;
import com.lowagie.text.Document;
import com.lowagie.text.Image;
import com.lowagie.text.PageSize;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfWriter;
import java.io.ByteArrayOutputStream;
import java.util.List;
import org.springframework.stereotype.Component;

/**
 * Joins the photos of a blood test on paper (one per sheet, in the order they were sent) into a single
 * PDF: one A4 page per photo, upright or lying down like the photo, with the photo as large as it fits.
 * Only JPEG and PNG, recognised by their first bytes (not by the name or the declared type).
 */
@Component
public class AnalysisPhotosPdf {

    /** Most photos a single blood test can have. */
    public static final int MAX_PHOTOS = 10;
    /** Larger sides are not photos of a sheet (and a PNG that size would take too much memory to read). */
    private static final int MAX_SIDE = 10_000;
    private static final long MAX_PIXELS = 50_000_000L;
    private static final float MARGIN = 18f;

    private static final byte[] JPEG = {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF};
    private static final byte[] PNG = {(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};

    /** Each photo as read, already checked: {@code build} receives them in order. */
    public byte[] build(List<byte[]> photos) {
        if (photos.isEmpty()) {
            throw new BusinessException("No se ha recibido ninguna foto.");
        }
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            Document doc = new Document(PageSize.A4, MARGIN, MARGIN, MARGIN, MARGIN);
            PdfWriter.getInstance(doc, out);
            int n = 0;
            for (byte[] bytes : photos) {
                n++;
                Image image = read(bytes, n);
                Rectangle page = image.getPlainWidth() > image.getPlainHeight() ? PageSize.A4.rotate() : PageSize.A4;
                doc.setPageSize(page);
                if (n == 1) doc.open();
                else doc.newPage();
                float maxW = page.getWidth() - 2 * MARGIN;
                float maxH = page.getHeight() - 2 * MARGIN;
                image.scaleToFit(maxW, maxH);
                image.setAbsolutePosition(
                        (page.getWidth() - image.getScaledWidth()) / 2,
                        (page.getHeight() - image.getScaledHeight()) / 2);
                doc.add(image);
            }
            doc.close();
            return out.toByteArray();
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException("No se pudieron unir las fotos en un PDF. Prueba a hacerlas de nuevo.");
        }
    }

    /** Checks that the bytes are a JPEG or PNG of a sensible size before handing them to OpenPDF. */
    public static void check(byte[] bytes, int position) {
        boolean jpeg = startsWith(bytes, JPEG);
        boolean png = startsWith(bytes, PNG);
        if (!jpeg && !png) {
            throw new BusinessException("La foto " + position + " no es una imagen válida (solo JPG o PNG).");
        }
        if (png) {
            // Width and height of the IHDR chunk, read before decoding the whole image.
            if (bytes.length < 24) {
                throw new BusinessException("La foto " + position + " no es una imagen válida (solo JPG o PNG).");
            }
            long w = readInt(bytes, 16);
            long h = readInt(bytes, 20);
            checkSize(w, h, position);
        }
    }

    private static Image read(byte[] bytes, int position) {
        check(bytes, position);
        Image image;
        try {
            image = Image.getInstance(bytes);
        } catch (Exception e) {
            throw new BusinessException("No se ha podido leer la foto " + position + ". Prueba a hacerla de nuevo.");
        }
        checkSize((long) image.getPlainWidth(), (long) image.getPlainHeight(), position);
        return image;
    }

    private static void checkSize(long w, long h, int position) {
        if (w <= 0 || h <= 0 || w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
            throw new BusinessException("La foto " + position + " es demasiado grande. Hazla de nuevo con la cámara del móvil.");
        }
    }

    private static boolean startsWith(byte[] bytes, byte[] prefix) {
        if (bytes.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if (bytes[i] != prefix[i]) return false;
        }
        return true;
    }

    private static long readInt(byte[] b, int at) {
        return ((long) (b[at] & 0xFF) << 24) | ((b[at + 1] & 0xFF) << 16) | ((b[at + 2] & 0xFF) << 8) | (b[at + 3] & 0xFF);
    }
}
