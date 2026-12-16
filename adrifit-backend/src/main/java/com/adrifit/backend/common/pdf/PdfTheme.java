package com.adrifit.backend.common.pdf;

import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.DocumentException;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.PdfContentByte;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfPTableEvent;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.InputStream;
import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The look of the generated PDFs, the same as the app's: its colours ({@code styles.scss}), Inter for the
 * text and Sora for the headings (embedded, so they look the same on every device and have the ″ ↑ ↓
 * that Helvetica lacks), rounded cards and pills. Any font that can't be loaded falls back to Helvetica.
 */
public final class PdfTheme {

    private static final Logger log = LoggerFactory.getLogger(PdfTheme.class);

    // Brand and ink, as in the app.
    public static final Color BRAND = new Color(0xFF, 0x6B, 0x1A);
    public static final Color BRAND_DEEP = new Color(0xF2, 0x47, 0x1C);
    public static final Color BRAND_LIGHT = new Color(0xFF, 0x8A, 0x3D);
    public static final Color BRAND_FG = new Color(0xC2, 0x48, 0x0B);
    public static final Color BRAND_50 = new Color(0xFF, 0xF5, 0xEF);
    public static final Color BRAND_100 = new Color(0xFF, 0xE9, 0xDC);
    public static final Color INK = new Color(0x15, 0x19, 0x22);
    public static final Color INVERSE = new Color(0x0C, 0x0F, 0x14);
    public static final Color TEXT = INK;
    public static final Color MUTED = new Color(0x5B, 0x62, 0x72);
    public static final Color SUBTLE = new Color(0x8A, 0x91, 0xA0);
    public static final Color BORDER = new Color(0xE8, 0xEA, 0xEE);
    public static final Color INK_100 = new Color(0xF1, 0xF2, 0xF5);
    public static final Color INK_50 = new Color(0xF7, 0xF8, 0xFA);
    public static final Color ON_DARK_1 = new Color(0xF1, 0xF2, 0xF5);
    public static final Color ON_DARK_3 = new Color(0xB8, 0xBD, 0xC7);
    public static final Color INFO_FG = new Color(0x1D, 0x4F, 0xB8);
    public static final Color INFO_BG = new Color(0xED, 0xF3, 0xFF);
    public static final Color INFO_BORDER = new Color(0xDB, 0xE6, 0xFF);
    public static final Color SUCCESS = new Color(0x16, 0xA3, 0x4A);
    public static final Color WARNING = new Color(0xD9, 0x77, 0x06);
    public static final Color VIOLET = new Color(0x7C, 0x5C, 0xFA);

    public static final BaseFont REGULAR = load("Inter-Regular", BaseFont.HELVETICA);
    public static final BaseFont MEDIUM = load("Inter-Medium", BaseFont.HELVETICA);
    public static final BaseFont SEMIBOLD = load("Inter-SemiBold", BaseFont.HELVETICA_BOLD);
    public static final BaseFont BOLD = load("Inter-Bold", BaseFont.HELVETICA_BOLD);
    public static final BaseFont ITALIC = load("Inter-Italic", BaseFont.HELVETICA_OBLIQUE);
    public static final BaseFont HEADING = load("Sora-Bold", BaseFont.HELVETICA_BOLD);
    public static final BaseFont HEADING_SEMI = load("Sora-SemiBold", BaseFont.HELVETICA_BOLD);

    private PdfTheme() {
    }

    private static BaseFont load(String name, String fallback) {
        try (InputStream in = PdfTheme.class.getResourceAsStream("/fonts/" + name + ".ttf")) {
            if (in == null) throw new IllegalStateException("fonts/" + name + ".ttf not found");
            return BaseFont.createFont(name + ".ttf", BaseFont.IDENTITY_H, BaseFont.EMBEDDED, true, in.readAllBytes(), null);
        } catch (Exception e) {
            log.warn("PDF font {} not available, using {}: {}", name, fallback, e.getMessage());
            try {
                return BaseFont.createFont(fallback, BaseFont.WINANSI, BaseFont.NOT_EMBEDDED);
            } catch (Exception ex) {
                throw new IllegalStateException("No PDF font available", ex);
            }
        }
    }

    /**
     * Size factor of the fonts and spacing ({@link #s}) while a day is built, so that a long day can be
     * shrunk to fit its page ({@link #fitOnPage}). 1 outside of that.
     */
    private static final ThreadLocal<Float> SCALE = ThreadLocal.withInitial(() -> 1f);

    public static Font font(BaseFont base, float size, Color color) {
        return new Font(base, size * SCALE.get(), Font.NORMAL, color);
    }

    /** A spacing or padding at the current scale: spacing shrinks faster than text, which has to stay readable. */
    public static float s(float points) {
        float k = SCALE.get();
        return points * k * k;
    }

    /** Text safe for the font: the fallback Helvetica has no minus sign, and null reads as empty. */
    public static String safe(String s) {
        return s == null ? "" : s.replace('−', '-');
    }

    public static Chunk chunk(String s, Font font) {
        return new Chunk(safe(s), font);
    }

    public static Paragraph para(String s, Font font) {
        Paragraph p = new Paragraph(chunk(s, font));
        p.setLeading(0, 1.35f);
        return p;
    }

    /** Small-caps style label: upper case with some letter spacing. */
    public static Chunk label(String s, Font font) {
        Chunk c = new Chunk(safe(s).toUpperCase(Locale.ROOT), font);
        c.setCharacterSpacing(0.6f);
        return c;
    }

    /**
     * A rounded pill behind the text, drawn by {@link PdfPageFrame#onGenericTag}. The text gets an en
     * space on each side so the pill has room around it.
     */
    public static Chunk pill(String s, Font font, Color background) {
        Chunk c = new Chunk(" " + safe(s) + " ", font);
        c.setGenericTag(PdfPageFrame.pillTag(background));
        return c;
    }

    /** A cell with no border, the given padding and nothing else. */
    public static PdfPCell cell(float padding) {
        PdfPCell cell = new PdfPCell();
        cell.setBorder(Rectangle.NO_BORDER);
        cell.setPadding(padding);
        cell.setUseAscender(true);
        cell.setUseDescender(true);
        return cell;
    }

    public static PdfPCell cell(Phrase phrase, float padding) {
        PdfPCell cell = new PdfPCell(phrase);
        cell.setBorder(Rectangle.NO_BORDER);
        cell.setPadding(padding);
        cell.setUseAscender(true);
        cell.setUseDescender(true);
        cell.setVerticalAlignment(Element.ALIGN_MIDDLE);
        return cell;
    }

    /** Thin line under the cell, to separate rows inside a card. */
    public static void lineBelow(PdfPCell cell) {
        cell.setBorder(Rectangle.BOTTOM);
        cell.setBorderColorBottom(INK_100);
        cell.setBorderWidthBottom(0.7f);
    }

    /** {@code color} mixed with white: {@code amount} 0 is the colour, 1 is white. */
    public static Color tint(Color color, float amount) {
        return new Color(
                Math.round(color.getRed() + (255 - color.getRed()) * amount),
                Math.round(color.getGreen() + (255 - color.getGreen()) * amount),
                Math.round(color.getBlue() + (255 - color.getBlue()) * amount));
    }

    public static void roundRect(PdfContentByte cb, float x, float y, float w, float h, float r, Color fill, Color stroke,
                                 float strokeWidth) {
        cb.saveState();
        cb.roundRectangle(x, y, w, h, Math.min(r, Math.min(w, h) / 2));
        if (fill != null) cb.setColorFill(fill);
        if (stroke != null) {
            cb.setColorStroke(stroke);
            cb.setLineWidth(strokeWidth);
        }
        if (fill != null && stroke != null) cb.fillStroke();
        else if (fill != null) cb.fill();
        else if (stroke != null) cb.stroke();
        cb.restoreState();
    }

    /**
     * Draws the table as a rounded card (fill, border and an optional accent bar on the left) behind its
     * rows, on each page the table is split across.
     */
    public static PdfPTableEvent card(Color fill, Color border, Color accent) {
        return (table, widths, heights, headerRows, rowStart, canvases) -> {
            float[] w = widths[0];
            float left = w[0];
            float right = w[w.length - 1];
            float top = heights[0];
            float bottom = heights[heights.length - 1];
            PdfContentByte under = canvases[PdfPTable.BACKGROUNDCANVAS];
            // A white card on the white page needs no fill, and a fill would hide the pills inside it
            // (drawn under the page's content).
            Color paint = Color.WHITE.equals(fill) ? null : fill;
            roundRect(under, left, bottom, right - left, top - bottom, 9, paint, border, 0.8f);
            if (accent != null) {
                under.saveState();
                under.setColorFill(accent);
                under.roundRectangle(left, bottom, 3.2f, top - bottom, 1.6f);
                under.fill();
                under.restoreState();
            }
        };
    }

    /** A one-column table, full width, to use as a card. */
    public static PdfPTable cardTable(float[] widths, Color fill, Color border, Color accent) {
        PdfPTable t = new PdfPTable(widths);
        t.setWidthPercentage(100);
        t.setTableEvent(card(fill, border, accent));
        t.setSplitLate(false);
        return t;
    }

    /** A soft card with an accent bar on the left: small label over the text. */
    public static PdfPTable callout(String label, String text, Color fill, Color border, Color accent, Color labelColor) {
        PdfPTable t = cardTable(new float[]{1f}, fill, border, accent);
        t.setSpacingAfter(8);
        PdfPCell c = cell(10);
        c.setPaddingLeft(16);
        c.setPaddingBottom(11);
        Paragraph l = new Paragraph(label(label, font(SEMIBOLD, 7, labelColor)));
        l.setSpacingAfter(3);
        c.addElement(l);
        c.addElement(para(text, font(REGULAR, 9.5f, TEXT)));
        t.addCell(c);
        return t;
    }

    /** "DÍA 1" chip and the day's name, with an optional note on the right. */
    public static PdfPTable dayHeader(int number, String name, String right) {
        PdfPTable t = new PdfPTable(new float[]{3f, 1.4f});
        t.setWidthPercentage(100);
        t.setSpacingBefore(s(4));
        t.setSpacingAfter(s(8));
        Phrase p = new Phrase();
        p.add(pill("DÍA " + number, font(BOLD, 8, Color.WHITE), INVERSE));
        p.add(new Chunk("   ", font(REGULAR, 10, TEXT)));
        p.add(chunk(name != null && !name.isBlank() ? name : "Día " + number, font(HEADING, 16, TEXT)));
        PdfPCell l = cell(p, 0);
        l.setPaddingBottom(s(4));
        t.addCell(l);
        PdfPCell r = cell(new Phrase(right != null ? right : "", font(MEDIUM, 8.5f, MUTED)), 0);
        r.setHorizontalAlignment(Element.ALIGN_RIGHT);
        r.setPaddingBottom(s(4));
        t.addCell(r);
        return t;
    }

    /** Scales tried, largest first, to fit a day on its page; below the last one it's no longer readable. */
    private static final float[] FIT_SCALES = {1f, 0.94f, 0.88f, 0.82f, 0.76f, 0.7f, 0.64f};

    /**
     * Adds the tables of one day so that the day fits on one page: built at full size if it fits in the
     * room left, otherwise again with smaller fonts and spacing until it does. If it doesn't fit even at
     * the smallest size in the room left, it starts a new page and tries again; a day too long for a
     * whole page is added at full size and runs on to the next.
     *
     * @param freshPage whether the day starts at the top of a page (the room is then the whole page)
     * @param reserve   points to keep free below the day (e.g. for a closing note)
     * @param build     builds the day's tables at the current scale (fonts via {@link #font}, spacing via {@link #s})
     */
    public static void fitOnPage(Document doc, PdfWriter writer, boolean freshPage, float reserve,
                                 Supplier<List<PdfPTable>> build) throws DocumentException {
        float width = doc.right() - doc.left();
        float fullPage = PdfPageFrame.PAGE.getHeight() - PdfPageFrame.TOP - PdfPageFrame.BOTTOM - reserve;
        float room = freshPage ? fullPage : writer.getVerticalPosition(true) - doc.bottom() - reserve;
        List<PdfPTable> tables = fit(build, width, room);
        if (tables == null && !freshPage) {
            doc.newPage();
            tables = fit(build, width, fullPage);
        }
        if (tables == null) {
            tables = build.get();
        }
        for (PdfPTable t : tables) {
            doc.add(t);
        }
    }

    private static List<PdfPTable> fit(Supplier<List<PdfPTable>> build, float width, float room) {
        for (float k : FIT_SCALES) {
            List<PdfPTable> tables;
            SCALE.set(k);
            try {
                tables = build.get();
            } finally {
                SCALE.remove();
            }
            float height = 4; // a little slack for rounding
            for (PdfPTable t : tables) {
                t.setTotalWidth(width);
                height += t.getTotalHeight() + t.spacingBefore() + t.spacingAfter();
            }
            if (height <= room) return tables;
        }
        return null;
    }

    /** A paragraph as a full-width table without borders, so that it can be measured with the rest of a day. */
    public static PdfPTable block(Paragraph p, float spacingAfter) {
        PdfPTable t = new PdfPTable(1);
        t.setWidthPercentage(100);
        t.setSpacingAfter(spacingAfter);
        PdfPCell c = cell(0);
        c.addElement(p);
        t.addCell(c);
        return t;
    }

    /** Spanish thousands separator: 1900 → "1.900". */
    public static String thousands(long n) {
        String s = Long.toString(Math.abs(n));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            if (i > 0 && (s.length() - i) % 3 == 0) sb.append('.');
            sb.append(s.charAt(i));
        }
        return (n < 0 ? "-" : "") + sb;
    }
}
