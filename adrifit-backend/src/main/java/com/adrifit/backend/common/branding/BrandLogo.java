package com.adrifit.backend.common.branding;

import com.lowagie.text.Image;
import java.io.InputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/** AdriFitt logo (classpath {@code branding/logo.png}) for generated PDFs. */
public final class BrandLogo {

    private static final Logger log = LoggerFactory.getLogger(BrandLogo.class);
    private static volatile byte[] bytes;

    private BrandLogo() {
    }

    /** A new image of the logo, or null if it can't be read (a missing logo never breaks the PDF). */
    public static Image image() {
        try {
            return Image.getInstance(load());
        } catch (Exception e) {
            log.warn("Could not read the logo for the PDF: {}", e.getMessage());
            return null;
        }
    }

    private static byte[] load() throws Exception {
        if (bytes == null) {
            try (InputStream in = BrandLogo.class.getResourceAsStream("/branding/logo.png")) {
                if (in == null) {
                    throw new IllegalStateException("branding/logo.png not found");
                }
                bytes = in.readAllBytes();
            }
        }
        return bytes;
    }
}
