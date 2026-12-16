package com.adrifit.backend.workout.service;

import static com.adrifit.backend.common.pdf.PdfTheme.*;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.common.pdf.PdfPageFrame;
import com.adrifit.backend.common.pdf.PdfTheme;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.domain.WorkoutExercise;
import com.adrifit.backend.workout.dto.BlockType;
import com.adrifit.backend.workout.dto.ExerciseBlock;
import com.adrifit.backend.workout.mapper.WorkoutMapper;
import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.Font;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WorkoutPdfService {

    private static final Logger log = LoggerFactory.getLogger(WorkoutPdfService.class);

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

    @Transactional(readOnly = true)
    public byte[] generateWorkoutPdf(Long workoutId, Long clientId) {
        try {
            Workout workout = workoutService.getEntityById(workoutId);
            Client client = clientService.getEntityById(clientId);
            Map<Integer, List<WorkoutExercise>> days = byDay(workout.getExercises());

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            Document document = PdfPageFrame.newDocument();
            PdfWriter writer = PdfWriter.getInstance(document, baos);
            String name = (client.getFirstName() + " " + client.getLastName()).trim();
            String date = LocalDate.now(clock).format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
            StringBuilder meta = new StringBuilder("Para ").append(name);
            if (days != null) meta.append("   ·   ").append(days.size()).append(days.size() == 1 ? " día" : " días");
            meta.append("   ·   Generado el ").append(date);
            writer.setPageEvent(new PdfPageFrame("Rutina de entrenamiento", workout.getName(), meta.toString(), name));
            document.open();
            PdfPageFrame.afterOpen(document);

            if (workout.getObjective() != null && !workout.getObjective().isBlank()) {
                document.add(PdfTheme.callout("Objetivo", workout.getObjective(), BRAND_50, BRAND_100, BRAND, BRAND_FG));
            }
            if (days == null) {
                addExercises(document, workout.getExercises());
            } else {
                boolean first = true;
                for (Map.Entry<Integer, List<WorkoutExercise>> day : days.entrySet()) {
                    List<WorkoutExercise> exs = day.getValue();
                    // One page per day (Iker, 2026-12-16): a printed day is one sheet to take to the gym,
                    // shrunk if it's long.
                    if (!first) document.newPage();
                    PdfTheme.fitOnPage(document, writer, !first, 0, () -> {
                        List<PdfPTable> tables = new ArrayList<>();
                        tables.add(PdfTheme.dayHeader(day.getKey(), exs.get(0).getDayName(), summary(exs)));
                        int n = 0;
                        for (WorkoutExercise ex : exs) tables.add(exerciseCard(ex, ++n));
                        return tables;
                    });
                    first = false;
                }
            }

            document.close();
            return baos.toByteArray();
        } catch (Exception e) {
            log.error("Error generating PDF for workoutId={} clientId={}: {}", workoutId, clientId, e.getMessage(), e);
            throw new RuntimeException("Error generating PDF: " + e.getMessage(), e);
        }
    }

    /** The exercises grouped by day, in order; null if none has a day. */
    private static Map<Integer, List<WorkoutExercise>> byDay(List<WorkoutExercise> exercises) {
        if (exercises.stream().noneMatch(e -> e.getDayNumber() != null)) return null;
        Map<Integer, List<WorkoutExercise>> grouped = new LinkedHashMap<>();
        for (WorkoutExercise ex : exercises) {
            grouped.computeIfAbsent(ex.getDayNumber() != null ? ex.getDayNumber() : 1, k -> new ArrayList<>()).add(ex);
        }
        return grouped;
    }

    /** "5 ejercicios · 18 series" (the series of every block, warm-ups included). */
    private String summary(List<WorkoutExercise> exercises) {
        int sets = 0;
        for (WorkoutExercise ex : exercises) {
            for (ExerciseBlock b : workoutMapper.blocks(ex)) {
                sets += b.sets() != null ? b.sets() : 1;
            }
        }
        return exercises.size() + (exercises.size() == 1 ? " ejercicio" : " ejercicios")
                + "  ·  " + sets + (sets == 1 ? " serie" : " series");
    }

    private void addExercises(Document doc, List<WorkoutExercise> exercises) throws Exception {
        int n = 0;
        for (WorkoutExercise ex : exercises) {
            doc.add(exerciseCard(ex, ++n));
        }
    }

    /**
     * One exercise as a card: number, name and muscle group; one row per block (its type as a coloured
     * pill, as in the app, and its details); the trainer's notes at the bottom.
     */
    private PdfPTable exerciseCard(WorkoutExercise ex, int number) {
        PdfPTable t = PdfTheme.cardTable(new float[]{1.35f, 4f}, Color.WHITE, BORDER, null);
        t.setKeepTogether(true);
        t.setSpacingAfter(s(9));

        Phrase head = new Phrase();
        head.add(PdfTheme.pill(String.valueOf(number), font(BOLD, 8.5f, Color.WHITE), BRAND));
        head.add(new Chunk("  ", font(REGULAR, 10, TEXT)));
        head.add(PdfTheme.chunk(ex.getExerciseName(), font(HEADING_SEMI, 11.5f, TEXT)));
        if (ex.getMuscleGroup() != null && !ex.getMuscleGroup().isBlank()) {
            head.add(new Chunk("   ", font(REGULAR, 10, TEXT)));
            head.add(PdfTheme.pill(ex.getMuscleGroup(), font(MEDIUM, 7.5f, MUTED), INK_100));
        }
        PdfPCell hc = PdfTheme.cell(head, 0);
        hc.setColspan(2);
        hc.setPadding(s(11));
        hc.setPaddingBottom(s(7));
        t.addCell(hc);

        Font rowFont = font(REGULAR, 9, TEXT);
        Font noteFont = font(ITALIC, 8, MUTED);
        List<ExerciseBlock> blocks = workoutMapper.blocks(ex);
        for (int i = 0; i < blocks.size(); i++) {
            ExerciseBlock block = blocks.get(i);
            Color color = blockColor(block.type());
            PdfPCell lc = PdfTheme.cell(s(0));
            lc.setPaddingLeft(s(11));
            lc.setPaddingTop(s(3));
            lc.setPaddingBottom(s(3));
            Paragraph lp = new Paragraph();
            lp.setLeading(0, 1.6f);
            lp.add(PdfTheme.pill(BlockText.label(block), font(SEMIBOLD, 7.5f, color), PdfTheme.tint(color, 0.88f)));
            lc.addElement(lp);
            t.addCell(lc);

            PdfPCell dc = PdfTheme.cell(s(0));
            dc.setPaddingRight(s(11));
            dc.setPaddingTop(s(3));
            dc.setPaddingBottom(s(3));
            // A chain prints its stretches on lines of their own (below), so its first line just sums it up.
            String details = block.type() == BlockType.CHAINED ? BlockText.chainHeader(block) : BlockText.details(block);
            Paragraph line = new Paragraph();
            line.setLeading(0, 1.45f);
            line.add(PdfTheme.chunk(details.isEmpty() ? "—" : details, rowFont));
            if (block.note() != null && !block.note().isBlank()) {
                line.add(PdfTheme.chunk("  ·  " + block.note().trim(), noteFont));
            }
            dc.addElement(line);
            if (block.type() == BlockType.CHAINED && block.segments() != null) {
                // Each stretch on its own line, so its rest (or "último tramo") reads at a glance.
                for (int k = 0; k < block.segments().size(); k++) {
                    Paragraph seg = PdfTheme.para(BlockText.segment(block.segments().get(k), k + 1,
                            k == block.segments().size() - 1), font(REGULAR, 8.5f, MUTED));
                    seg.setIndentationLeft(s(8));
                    dc.addElement(seg);
                }
            }
            t.addCell(dc);
        }

        boolean hasNotes = ex.getNotes() != null && !ex.getNotes().isBlank();
        PdfPCell nc = PdfTheme.cell(s(0));
        nc.setColspan(2);
        nc.setPaddingLeft(s(11));
        nc.setPaddingRight(s(11));
        nc.setPaddingBottom(s(hasNotes ? 10 : 6));
        nc.setPaddingTop(s(hasNotes ? 6 : 0));
        if (hasNotes) {
            Paragraph np = new Paragraph();
            np.setLeading(0, 1.4f);
            np.add(PdfTheme.label("Notas  ", font(SEMIBOLD, 6.5f, SUBTLE)));
            np.add(PdfTheme.chunk(ex.getNotes(), font(REGULAR, 8.5f, MUTED)));
            nc.addElement(np);
            nc.setBorder(com.lowagie.text.Rectangle.TOP);
            nc.setBorderColorTop(INK_100);
            nc.setBorderWidthTop(0.7f);
        }
        t.addCell(nc);
        return t;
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
}
