package com.adrifit.backend.common.pdf;

import static com.adrifit.backend.common.pdf.PdfTheme.BORDER;
import static com.adrifit.backend.common.pdf.PdfTheme.BRAND;
import static com.adrifit.backend.common.pdf.PdfTheme.BRAND_DEEP;
import static com.adrifit.backend.common.pdf.PdfTheme.BRAND_LIGHT;
import static com.adrifit.backend.common.pdf.PdfTheme.HEADING;
import static com.adrifit.backend.common.pdf.PdfTheme.INK;
import static com.adrifit.backend.common.pdf.PdfTheme.MEDIUM;
import static com.adrifit.backend.common.pdf.PdfTheme.MUTED;
import static com.adrifit.backend.common.pdf.PdfTheme.ON_DARK_1;
import static com.adrifit.backend.common.pdf.PdfTheme.ON_DARK_3;
import static com.adrifit.backend.common.pdf.PdfTheme.REGULAR;
import static com.adrifit.backend.common.pdf.PdfTheme.SEMIBOLD;
import static com.adrifit.backend.common.pdf.PdfTheme.SUBTLE;
import static com.adrifit.backend.common.pdf.PdfTheme.font;

import com.adrifit.backend.common.branding.BrandLogo;
import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Image;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.ColumnText;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPageEventHelper;
import com.lowagie.text.pdf.PdfTemplate;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.util.Locale;

/**
 * The frame of every page of a generated PDF: a dark cover band on the first page (logo, kind of
 * document, title and who it's for), a slim running header on the rest, and a footer with the page
 * number ("Página 2 de 3"). Also draws the pills of {@link PdfTheme#pill}.
 */
public class PdfPageFrame extends PdfPageEventHelper {

    public static final Rectangle PAGE = PageSize.A4;
    public static final float SIDE = 40;
    /** Top margin of the pages after the first, below the running header. */
    public static final float TOP = 64;
    public static final float BOTTOM = 56;
    /** Height of the cover band of the first page. */
    public static final float HERO = 168;

    private static final String PILL = "pill:";

    private final String kind;
    private final String title;
    private final String meta;
    private final String runningRight;
    private PdfTemplate total;
    /** One image for every page, so the logo is embedded once. */
    private final Image logo = BrandLogo.image();

    /**
     * @param kind         what the document is ("Plan de nutrición"), shown above the title
     * @param title        the routine or diet name
     * @param meta         one line under the title: who it's for, dates…
     * @param runningRight right side of the running header (the client's name, or null)
     */
    public PdfPageFrame(String kind, String title, String meta, String runningRight) {
        this.kind = kind;
        this.title = PdfTheme.safe(title);
        this.meta = meta;
        this.runningRight = runningRight;
    }

    /** A document with this frame: the first page leaves room for the cover band. */
    public static Document newDocument() {
        return new Document(PAGE, SIDE, SIDE, HERO + 26, BOTTOM);
    }

    /** Call right after {@code doc.open()}: the pages after the first start below the running header. */
    public static void afterOpen(Document doc) {
        doc.setMargins(SIDE, SIDE, TOP, BOTTOM);
    }

    static String pillTag(Color background) {
        return PILL + Integer.toHexString(background.getRGB() & 0xFFFFFF);
    }

    @Override
    public void onOpenDocument(PdfWriter writer, Document document) {
        total = writer.getDirectContent().createTemplate(40, 12);
    }

    @Override
    public void onStartPage(PdfWriter writer, Document document) {
        if (writer.getPageNumber() == 1) {
            drawHero(writer.getDirectContentUnder());
        } else {
            drawRunningHeader(writer.getDirectContent());
        }
    }

    @Override
    public void onEndPage(PdfWriter writer, Document document) {
        PdfContentByte cb = writer.getDirectContent();
        float y = 30;
        cb.saveState();
        cb.setColorStroke(BORDER);
        cb.setLineWidth(0.7f);
        cb.moveTo(SIDE, y + 14);
        cb.lineTo(PAGE.getWidth() - SIDE, y + 14);
        cb.stroke();
        cb.restoreState();

        Phrase left = new Phrase();
        left.add(new Chunk("AdriFitt", font(SEMIBOLD, 7.5f, INK)));
        left.add(new Chunk("  ·  adrifitt.app", font(REGULAR, 7.5f, SUBTLE)));
        ColumnText.showTextAligned(cb, Element.ALIGN_LEFT, left, SIDE, y, 0);

        String page = "Página " + writer.getPageNumber() + " de ";
        float right = PAGE.getWidth() - SIDE - 12;
        ColumnText.showTextAligned(cb, Element.ALIGN_RIGHT,
                new Phrase(page, font(REGULAR, 7.5f, SUBTLE)), right, y, 0);
        cb.addTemplate(total, right + 2, y);
    }

    @Override
    public void onCloseDocument(PdfWriter writer, Document document) {
        total.beginText();
        total.setFontAndSize(REGULAR, 7.5f);
        total.setColorFill(SUBTLE);
        total.setTextMatrix(0, 0);
        total.showText(String.valueOf(writer.getPageNumber() - 1));
        total.endText();
    }

    @Override
    public void onGenericTag(PdfWriter writer, Document document, Rectangle rect, String text) {
        if (text == null || !text.startsWith(PILL)) return;
        Color bg = new Color(Integer.parseInt(text.substring(PILL.length()), 16));
        float h = rect.getHeight() + 2.4f;
        PdfTheme.roundRect(writer.getDirectContentUnder(), rect.getLeft(), rect.getBottom() - 1.8f,
                rect.getWidth(), h, h / 2, bg, null, 0);
    }

    private void drawHero(PdfContentByte cb) {
        float w = PAGE.getWidth();
        float top = PAGE.getHeight();
        float bottom = top - HERO;
        cb.saveState();
        cb.setColorFill(INK);
        cb.rectangle(0, bottom, w, HERO);
        cb.fill();
        // Soft brand glow in the corner, like the app's hero cards (kept inside the band).
        cb.saveState();
        cb.rectangle(0, bottom, w, HERO);
        cb.clip();
        cb.newPath();
        for (int i = 0; i < 24; i++) {
            float r = 170 - i * 6.5f;
            cb.setColorFill(blend(INK, BRAND, 0.02f + i * 0.0095f));
            cb.circle(w - 30, top - 10, r);
            cb.fill();
        }
        cb.restoreState();
        // Brand gradient strip at the bottom of the band.
        int steps = 60;
        for (int i = 0; i < steps; i++) {
            float t = i / (float) (steps - 1);
            Color c = t < 0.45f ? blend(BRAND_LIGHT, BRAND, t / 0.45f) : blend(BRAND, BRAND_DEEP, (t - 0.45f) / 0.55f);
            cb.setColorFill(c);
            cb.rectangle(w * i / steps, bottom, w / steps + 0.5f, 4);
            cb.fill();
        }
        cb.restoreState();

        // Logo and brand.
        float logoSize = 34;
        float rowY = top - 30 - logoSize;
        if (logo != null) {
            try {
                logo.scaleToFit(logoSize, logoSize);
                logo.setAbsolutePosition(SIDE, rowY);
                cb.addImage(logo);
            } catch (Exception ignored) {
                // A logo that can't be drawn never breaks the PDF.
            }
        }
        float textX = SIDE + (logo != null ? logoSize + 10 : 0);
        ColumnText.showTextAligned(cb, Element.ALIGN_LEFT,
                new Phrase("AdriFitt", font(HEADING, 14, ON_DARK_1)), textX, rowY + 17, 0);
        Chunk kindChunk = new Chunk(kind.toUpperCase(Locale.ROOT), font(SEMIBOLD, 7.5f, BRAND_LIGHT));
        kindChunk.setCharacterSpacing(1.2f);
        ColumnText.showTextAligned(cb, Element.ALIGN_LEFT, new Phrase(kindChunk), textX, rowY + 4, 0);

        // Title (up to two lines) and meta line.
        ColumnText ct = new ColumnText(cb);
        Paragraph t = new Paragraph(new Chunk(title, font(HEADING, 24, Color.WHITE)));
        t.setLeading(0, 1.12f);
        ct.setSimpleColumn(SIDE, bottom + 34, w - SIDE - 30, rowY - 12);
        ct.addElement(t);
        try {
            ct.go();
        } catch (Exception ignored) {
            // Too long a title is cut rather than breaking the PDF.
        }
        if (meta != null && !meta.isBlank()) {
            ColumnText.showTextAligned(cb, Element.ALIGN_LEFT,
                    new Phrase(PdfTheme.safe(meta), font(REGULAR, 9, ON_DARK_3)), SIDE, bottom + 20, 0);
        }
    }

    private void drawRunningHeader(PdfContentByte cb) {
        float top = PAGE.getHeight() - 30;
        float x = SIDE;
        if (logo != null) {
            try {
                logo.scaleToFit(14, 14);
                logo.setAbsolutePosition(SIDE, top - 4);
                cb.addImage(logo);
                x += 19;
            } catch (Exception ignored) {
                // see drawHero
            }
        }
        Phrase left = new Phrase();
        left.add(new Chunk("AdriFitt", font(HEADING, 8.5f, INK)));
        left.add(new Chunk("   " + title, font(MEDIUM, 8, MUTED)));
        ColumnText.showTextAligned(cb, Element.ALIGN_LEFT, left, x, top, 0);
        if (runningRight != null && !runningRight.isBlank()) {
            ColumnText.showTextAligned(cb, Element.ALIGN_RIGHT,
                    new Phrase(PdfTheme.safe(runningRight), font(REGULAR, 8, SUBTLE)), PAGE.getWidth() - SIDE, top, 0);
        }
        cb.saveState();
        cb.setColorFill(BRAND);
        cb.rectangle(SIDE, top - 12, 28, 2);
        cb.fill();
        cb.setColorFill(BORDER);
        cb.rectangle(SIDE + 28, top - 11.6f, PAGE.getWidth() - 2 * SIDE - 28, 0.7f);
        cb.fill();
        cb.restoreState();
    }

    private static Color blend(Color a, Color b, float t) {
        t = Math.max(0, Math.min(1, t));
        return new Color(
                Math.round(a.getRed() + (b.getRed() - a.getRed()) * t),
                Math.round(a.getGreen() + (b.getGreen() - a.getGreen()) * t),
                Math.round(a.getBlue() + (b.getBlue() - a.getBlue()) * t));
    }
}
