package com.adrifit.backend.workout.service;

import com.adrifit.backend.common.branding.BrandLogo;
import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import com.adrifit.backend.workout.mapper.WorkoutMapper;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.BaseFont;
import com.lowagie.text.pdf.FontSelector;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WorkoutPdfService {

    private static final Logger log = LoggerFactory.getLogger(WorkoutPdfService.class);

    private static final Color ORANGE = new Color(0xF9, 0x73, 0x16);
    private static final Color DARK   = new Color(0x1E, 0x29, 0x3B);
    private static final Color GRAY   = new Color(0x64, 0x74, 0x8B);
    private static final Color LIGHT  = new Color(0xF8, 0xFA, 0xFC);

    /** Symbol font (standard, not embedded) for ″ ↑ ↓; null if it can't be loaded (they're skipped). */
    private static final BaseFont SYMBOL = symbolFont();

    private final WorkoutService workoutService;
    private final ClientService clientService;
    private final WorkoutMapper workoutMapper;
    private final Clock clock;

    public WorkoutPdfService(WorkoutService workoutService, ClientService clientService, WorkoutMapper workoutMapper, Clock clock) {
        this.clock = clock;
        this.workoutService = workoutService;
        this.clientService = clientService;
        this.workoutMapper = workoutMapper;
    }

    private static BaseFont symbolFont() {
        try {
            return BaseFont.createFont(BaseFont.SYMBOL, "Symbol", BaseFont.NOT_EMBEDDED);
        } catch (Exception e) {
            LoggerFactory.getLogger(WorkoutPdfService.class).warn("Symbol font not available: {}", e.getMessage());
            return null;
        }
    }

    @Transactional(readOnly = true)
    public byte[] generateWorkoutPdf(Long workoutId, Long clientId) {
        try {
            Workout workout = workoutService.getEntityById(workoutId);
            Client client = clientService.getEntityById(clientId);

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            Document document = new Document(PageSize.A4, 40, 40, 60, 40);
            PdfWriter.getInstance(document, baos);
            document.open();

            addHeader(document, client, workout);
            addExerciseTable(document, workout);
            addFooter(document);

            document.close();
            return baos.toByteArray();
        } catch (Exception e) {
            log.error("Error generating PDF for workoutId={} clientId={}: {}", workoutId, clientId, e.getMessage(), e);
            throw new RuntimeException("Error generating PDF: " + e.getMessage(), e);
        }
    }

    private void addHeader(Document doc, Client client, Workout workout) {
        try {
            BrandLogo.addTo(doc, 64);
            Font brandFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 22, ORANGE);
            Paragraph brand = new Paragraph("AdriFitt", brandFont);
            brand.setAlignment(Element.ALIGN_CENTER);
            brand.setSpacingAfter(4);
            doc.add(brand);

            Font subFont = FontFactory.getFont(FontFactory.HELVETICA, 10, GRAY);
            Paragraph sub = new Paragraph("Plataforma de entrenamiento personal", subFont);
            sub.setAlignment(Element.ALIGN_CENTER);
            sub.setSpacingAfter(20);
            doc.add(sub);

            Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 16, DARK);
            Paragraph title = new Paragraph(workout.getName(), titleFont);
            title.setAlignment(Element.ALIGN_LEFT);
            title.setSpacingAfter(4);
            doc.add(title);

            Font metaFont = FontFactory.getFont(FontFactory.HELVETICA, 10, GRAY);
            String date = LocalDate.now(clock).format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
            Paragraph meta = new Paragraph(
                    "Cliente: " + client.getFirstName() + " " + client.getLastName()
                    + "   ·   Generado: " + date, metaFont);
            meta.setSpacingAfter(6);
            doc.add(meta);

            if (workout.getObjective() != null && !workout.getObjective().isBlank()) {
                Font objFont = FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 10, GRAY);
                Paragraph obj = new Paragraph("Objetivo: " + workout.getObjective(), objFont);
                obj.setSpacingAfter(20);
                doc.add(obj);
            } else {
                Paragraph sp = new Paragraph(" ");
                sp.setSpacingAfter(12);
                doc.add(sp);
            }
        } catch (Exception e) {
            throw new RuntimeException("Error building PDF header", e);
        }
    }

    private void addExerciseTable(Document doc, Workout workout) {
        try {
            List<WorkoutExercise> exercises = workout.getExercises();
            boolean hasDays = exercises.stream().anyMatch(e -> e.getDayNumber() != null);

            if (hasDays) {
                // Group by dayNumber
                java.util.Map<Integer, List<WorkoutExercise>> grouped = new java.util.LinkedHashMap<>();
                for (WorkoutExercise ex : exercises) {
                    int day = ex.getDayNumber() != null ? ex.getDayNumber() : 1;
                    grouped.computeIfAbsent(day, k -> new java.util.ArrayList<>()).add(ex);
                }
                for (java.util.Map.Entry<Integer, List<WorkoutExercise>> entry : grouped.entrySet()) {
                    int dayNum = entry.getKey();
                    List<WorkoutExercise> dayExs = entry.getValue();
                    String dayName = dayExs.get(0).getDayName() != null ? dayExs.get(0).getDayName() : "Día " + dayNum;

                    Font dayFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 11, DARK);
                    Paragraph dayTitle = new Paragraph("DÍA " + dayNum + " — " + dayName, dayFont);
                    dayTitle.setSpacingBefore(16);
                    dayTitle.setSpacingAfter(6);
                    doc.add(dayTitle);

                    addDayTable(doc, dayExs);
                }
            } else {
                addDayTable(doc, exercises);
            }
        } catch (Exception e) {
            throw new RuntimeException("Error building PDF table", e);
        }
    }

    /** One row per exercise: name (+ muscle group) | one line per block | notes. */
    private void addDayTable(Document doc, java.util.List<WorkoutExercise> exercises) throws Exception {
        PdfPTable table = new PdfPTable(new float[]{3f, 5.2f, 3.3f});
        table.setWidthPercentage(100);
        table.setSpacingBefore(4);
        table.setHeaderRows(1);

        String[] headers = {"Ejercicio", "Series", "Notas"};
        Font hFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8, Color.WHITE);
        for (String h : headers) {
            PdfPCell cell = new PdfPCell(new Phrase(h, hFont));
            cell.setBackgroundColor(ORANGE);
            cell.setPadding(6);
            cell.setBorder(Rectangle.NO_BORDER);
            table.addCell(cell);
        }

        Font nameFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 9, DARK);
        Font muscleFont = FontFactory.getFont(FontFactory.HELVETICA, 7.5f, GRAY);
        Font rowFont = FontFactory.getFont(FontFactory.HELVETICA, 8.5f, DARK);
        Font noteFont = FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 7.5f, GRAY);
        boolean alt = false;
        for (WorkoutExercise ex : exercises) {
            Color bg = alt ? LIGHT : Color.WHITE;

            PdfPCell name = cell(bg);
            name.addElement(paragraph(text(ex.getExerciseName(), nameFont)));
            if (ex.getMuscleGroup() != null && !ex.getMuscleGroup().isBlank()) {
                name.addElement(paragraph(text(ex.getMuscleGroup(), muscleFont)));
            }
            table.addCell(name);

            PdfPCell series = cell(bg);
            for (ExerciseBlock block : workoutMapper.blocks(ex)) {
                Font labelFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8.5f, blockColor(block.type()));
                // A chain prints its stretches on lines of their own (below), so its first line just sums it up.
                String details = block.type() == BlockType.CHAINED ? BlockText.chainHeader(block) : BlockText.details(block);
                Paragraph line = paragraph(text(BlockText.label(block) + (details.isEmpty() ? "" : ": "), labelFont));
                line.add(text(details, rowFont));
                if (block.note() != null && !block.note().isBlank()) {
                    line.add(text(" — " + block.note().trim(), noteFont));
                }
                line.setSpacingAfter(2);
                series.addElement(line);
                if (block.type() == BlockType.CHAINED && block.segments() != null) {
                    // Each stretch on its own line, so its rest (or "último tramo") reads at a glance.
                    for (int i = 0; i < block.segments().size(); i++) {
                        Paragraph seg = paragraph(text(BlockText.segment(block.segments().get(i), i + 1,
                                i == block.segments().size() - 1), rowFont));
                        seg.setIndentationLeft(8);
                        seg.setSpacingAfter(1);
                        series.addElement(seg);
                    }
                }
            }
            table.addCell(series);

            PdfPCell notes = cell(bg);
            notes.addElement(paragraph(text(ex.getNotes() != null && !ex.getNotes().isBlank() ? ex.getNotes() : "—", rowFont)));
            table.addCell(notes);
            alt = !alt;
        }

        doc.add(table);
    }

    private static PdfPCell cell(Color bg) {
        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(bg);
        cell.setPadding(6);
        cell.setPaddingTop(3);
        cell.setBorder(Rectangle.NO_BORDER);
        return cell;
    }

    private static Paragraph paragraph(Phrase phrase) {
        Paragraph p = new Paragraph();
        p.setLeading(0, 1.25f);
        p.add(phrase);
        return p;
    }

    /**
     * Text in the given font, with the symbols Helvetica lacks (tempo ″ ↑ ↓ of the blocks and the
     * notes) taken from the Symbol font.
     */
    private static Phrase text(String s, Font font) {
        FontSelector selector = new FontSelector();
        selector.addFont(font);
        if (SYMBOL != null) {
            selector.addFont(new Font(SYMBOL, font.getSize(), Font.NORMAL, font.getColor()));
        }
        return selector.process(s.replace('−', '-'));
    }

    private static Color blockColor(BlockType type) {
        return switch (type) {
            case WARMUP -> new Color(0x1D, 0x4E, 0xD8);
            case NORMAL -> new Color(0x15, 0x80, 0x3D);
            case TOP_SET -> new Color(0xB4, 0x23, 0x18);
            case BACK_OFF -> new Color(0x0F, 0x76, 0x6E);
            case REST_PAUSE -> new Color(0x6D, 0x28, 0xD9);
            case DROP_SET -> new Color(0xC2, 0x41, 0x0C);
            case MYO_REPS -> new Color(0xBE, 0x18, 0x5D);
            case CLUSTER -> new Color(0x0E, 0x74, 0x90);
            case SUPERSET -> new Color(0xA1, 0x62, 0x07);
            case ISOMETRIC -> new Color(0x43, 0x38, 0xCA);
            case AMRAP -> new Color(0xB9, 0x1C, 0x1C);
            case CHAINED -> new Color(0x4D, 0x7C, 0x0F);
            case OTHER -> new Color(0x47, 0x55, 0x69);
        };
    }

    private void addFooter(Document doc) {
        try {
            Font footFont = FontFactory.getFont(FontFactory.HELVETICA, 8, GRAY);
            Paragraph footer = new Paragraph("Generado por AdriFitt · adrifitt.app", footFont);
            footer.setAlignment(Element.ALIGN_CENTER);
            footer.setSpacingBefore(24);
            doc.add(footer);
        } catch (Exception e) {
            throw new RuntimeException("Error building PDF footer", e);
        }
    }
}
