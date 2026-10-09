package com.adrifit.backend.diet.service;

import com.adrifit.backend.common.branding.BrandLogo;
import com.adrifit.backend.common.exception.ResourceNotFoundException;
import com.adrifit.backend.common.security.SecurityUtils;
import com.adrifit.backend.plan.domain.Plan;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.domain.Diet;
import com.adrifit.backend.diet.domain.DietAlternative;
import com.adrifit.backend.diet.domain.DietDay;
import com.adrifit.backend.diet.domain.DietFood;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Font;
import com.lowagie.text.FontFactory;
import com.lowagie.text.PageSize;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.Rectangle;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DietPdfService {

    private static final Logger log = LoggerFactory.getLogger(DietPdfService.class);

    private static final Color ORANGE = new Color(0xF9, 0x73, 0x16);
    private static final Color DARK   = new Color(0x1E, 0x29, 0x3B);
    private static final Color GRAY   = new Color(0x64, 0x74, 0x8B);
    private static final Color LIGHT  = new Color(0xF8, 0xFA, 0xFC);
    private final ClientService clientService;
    private final ClientDietRepository clientDietRepository;
    private final SubscriptionService subscriptionService;
    private final DietService dietService;
    private final Clock clock;

    public DietPdfService(ClientService clientService,
                          ClientDietRepository clientDietRepository,
                          SubscriptionService subscriptionService,
                          DietService dietService,
                          Clock clock) {
        this.clock = clock;
        this.dietService = dietService;
        this.clientService = clientService;
        this.clientDietRepository = clientDietRepository;
        this.subscriptionService = subscriptionService;
    }

    /**
     * Trainer: any client. Client: only itself and only if its plan includes PDF export.
     */
    @Transactional(readOnly = true)
    public byte[] generateForClient(Long clientId) {
        Client client = clientService.assertCanAccess(clientId);
        if (!SecurityUtils.isTrainer()) {
            subscriptionService.requireFeature(clientId, Plan::isPdfExportEnabled,
                    "Tu plan actual no incluye la exportación a PDF");
        }
        ClientDiet cd = clientDietRepository.findByClient_IdAndActiveTrue(clientId)
                .orElseThrow(() -> new ResourceNotFoundException("Cliente sin dieta activa"));
        return generate(client, cd.getDiet(), cd);
    }

    @Transactional(readOnly = true)
    public byte[] generateForCurrentClient(Long clientId) {
        return generateForClient(clientId);
    }

    /**
     * Trainer: the diet itself, assigned or not (no client data). A diet of the other space is not found,
     * like any lookup by id.
     */
    @Transactional(readOnly = true)
    public byte[] generateForDiet(Long dietId) {
        return generate(null, dietService.getEntityById(dietId), null);
    }

    /** {@code client} and {@code cd} are null for the PDF of the diet alone (trainer's diet detail). */
    private byte[] generate(Client client, Diet diet, ClientDiet cd) {
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            Document doc = new Document(PageSize.A4, 40, 40, 60, 40);
            PdfWriter.getInstance(doc, baos);
            doc.open();

            addHeader(doc, client, diet, cd);
            addDietBody(doc, diet);
            addFooter(doc);

            doc.close();
            return baos.toByteArray();
        } catch (Exception e) {
            log.error("Error generating diet PDF for clientId={} dietId={}: {}", client != null ? client.getId() : null,
                    diet.getId(), e.getMessage(), e);
            throw new RuntimeException("Error generating diet PDF: " + e.getMessage(), e);
        }
    }

    private void addHeader(Document doc, Client client, Diet diet, ClientDiet cd) throws Exception {
        BrandLogo.addTo(doc, 64);
        Font brandFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 22, ORANGE);
        Paragraph brand = new Paragraph("AdriFitt", brandFont);
        brand.setAlignment(Element.ALIGN_CENTER);
        brand.setSpacingAfter(4);
        doc.add(brand);

        Font subFont = FontFactory.getFont(FontFactory.HELVETICA, 10, GRAY);
        Paragraph sub = new Paragraph(client != null ? "Plan de nutrición personalizado" : "Plan de nutrición", subFont);
        sub.setAlignment(Element.ALIGN_CENTER);
        sub.setSpacingAfter(20);
        doc.add(sub);

        Font titleFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 16, DARK);
        Paragraph title = new Paragraph(diet.getName(), titleFont);
        title.setSpacingAfter(4);
        doc.add(title);

        Font metaFont = FontFactory.getFont(FontFactory.HELVETICA, 10, GRAY);
        String date = LocalDate.now(clock).format(DateTimeFormatter.ofPattern("dd/MM/yyyy"));
        if (client == null || cd == null) {
            int days = diet.getDays() == null ? 0 : diet.getDays().size();
            doc.add(new Paragraph("Generado: " + date + "   ·   " + days + (days == 1 ? " día" : " días"), metaFont));
            if (diet.getDescription() != null && !diet.getDescription().isBlank()) {
                Paragraph desc = new Paragraph(diet.getDescription(), metaFont);
                desc.setSpacingBefore(6);
                doc.add(desc);
            }
        } else {
            String assignedStr = cd.getAssignedAt() != null
                    ? LocalDate.ofInstant(cd.getAssignedAt(), clock.getZone())
                        .format(DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                    : "—";
            doc.add(new Paragraph("Cliente: " + client.getFirstName() + " " + client.getLastName()
                    + "   ·   Generado: " + date + "   ·   Asignada: " + assignedStr, metaFont));
        }

        if (diet.getObjective() != null && !diet.getObjective().isBlank()) {
            Font objFont = FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 10, GRAY);
            Paragraph obj = new Paragraph("Objetivo: " + diet.getObjective(), objFont);
            obj.setSpacingAfter(16);
            doc.add(obj);
        }

        if (cd != null && cd.getTrainerNotes() != null && !cd.getTrainerNotes().isBlank()) {
            Font noteFont = FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 9, GRAY);
            Paragraph note = new Paragraph("Notas del entrenador: " + cd.getTrainerNotes(), noteFont);
            note.setSpacingAfter(16);
            doc.add(note);
        }
    }

    private void addDietBody(Document doc, Diet diet) throws Exception {
        if (diet.getDays() == null) return;
        Font dayFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 12, DARK);
        Font mealFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10, DARK);
        Font noteFont = FontFactory.getFont(FontFactory.HELVETICA_OBLIQUE, 9, GRAY);

        for (DietDay day : diet.getDays()) {
            Paragraph dayTitle = new Paragraph("DÍA " + (day.getDayNumber() != null ? day.getDayNumber() : (day.getOrderIndex() + 1))
                    + " — " + day.getName(), dayFont);
            dayTitle.setSpacingBefore(18);
            dayTitle.setSpacingAfter(4);
            doc.add(dayTitle);

            if (day.getNotes() != null && !day.getNotes().isBlank()) {
                doc.add(new Paragraph(day.getNotes(), noteFont));
            }

            if (day.getMeals() == null) continue;
            for (DietMeal meal : day.getMeals()) {
                Paragraph mealTitle = new Paragraph(
                        (meal.getTime() != null && !meal.getTime().isBlank()
                                ? meal.getTime() + " — " : "")
                                + meal.getName(), mealFont);
                mealTitle.setSpacingBefore(10);
                mealTitle.setSpacingAfter(4);
                doc.add(mealTitle);

                if (meal.getNotes() != null && !meal.getNotes().isBlank()) {
                    doc.add(new Paragraph(meal.getNotes(), noteFont));
                }

                if (meal.getFoods() != null && !meal.getFoods().isEmpty()) {
                    addFoodTable(doc, meal);
                }
            }
        }
    }

    private void addFoodTable(Document doc, DietMeal meal) throws Exception {
        PdfPTable table = new PdfPTable(new float[]{3f, 1.5f, 1f, 1f, 1f, 1f, 3f});
        table.setWidthPercentage(100);
        table.setSpacingBefore(4);
        table.setSpacingAfter(4);

        String[] headers = {"Alimento", "Cantidad", "Kcal", "Prot.", "HC", "Grasas", "Alternativas / Notas"};
        Font hFont = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8, Color.WHITE);
        for (String h : headers) {
            PdfPCell cell = new PdfPCell(new Phrase(h, hFont));
            cell.setBackgroundColor(ORANGE);
            cell.setPadding(5);
            cell.setBorder(Rectangle.NO_BORDER);
            table.addCell(cell);
        }

        Font rowFont = FontFactory.getFont(FontFactory.HELVETICA, 8, DARK);
        Font subFont = FontFactory.getFont(FontFactory.HELVETICA, 7, GRAY);
        boolean alt = false;
        for (DietFood food : meal.getFoods()) {
            Color bg = alt ? LIGHT : Color.WHITE;
            addCell(table, nameWithOrigin(food.getFoodName(), food.getBrand(), food.getSupermarket(), rowFont, subFont), bg);
            addCell(table, fmtQty(food.getQuantity(), food.getUnit()), rowFont, bg);
            addCell(table, fmtNum(food.getCalories()), rowFont, bg);
            addCell(table, fmtNum(food.getProteinGrams()), rowFont, bg);
            addCell(table, fmtNum(food.getCarbsGrams()), rowFont, bg);
            addCell(table, fmtNum(food.getFatGrams()), rowFont, bg);
            addCell(table, buildAltNotes(food, rowFont, subFont), bg);
            alt = !alt;
        }
        doc.add(table);
    }

    /** "Arroz largo" and, below in small gray, "Hacendado · Mercadona" when it was picked from the catalog. */
    private Phrase nameWithOrigin(String name, String brand, String supermarket, Font font, Font subFont) {
        Phrase p = new Phrase(name != null ? name : "—", font);
        String origin = origin(brand, supermarket);
        if (origin != null) {
            p.add(new Chunk("\n" + origin, subFont));
        }
        return p;
    }

    private static String origin(String brand, String supermarket) {
        String b = brand == null || brand.isBlank() ? null : brand.strip();
        String s = supermarket == null || supermarket.isBlank() ? null : supermarket.strip();
        if (b == null && s == null) return null;
        return b == null ? s : s == null ? b : b + " · " + s;
    }

    /** Notes, then each alternative with its quantity, kcal and macros (and brand · supermarket below). */
    private Phrase buildAltNotes(DietFood food, Font font, Font subFont) {
        Phrase p = new Phrase();
        p.setFont(font);
        if (food.getNotes() != null && !food.getNotes().isBlank()) p.add(new Chunk(food.getNotes(), font));
        if (food.getAlternatives() != null) {
            for (DietAlternative a : food.getAlternatives()) {
                if (!p.isEmpty()) p.add(new Chunk("\n", font));
                // Helvetica (WinAnsi) has the bullet but no arrows.
                StringBuilder sb = new StringBuilder("• ").append(a.getAlternativeName());
                if (a.getQuantity() != null) sb.append(" ").append(fmtQty(a.getQuantity(), a.getUnit()));
                String macros = altMacros(a);
                if (macros != null) sb.append(" · ").append(macros);
                p.add(new Chunk(sb.toString(), font));
                String origin = origin(a.getBrand(), a.getSupermarket());
                if (origin != null) p.add(new Chunk("\n   " + origin, subFont));
            }
        }
        if (p.isEmpty()) p.add(new Chunk("—", font));
        return p;
    }

    private String altMacros(DietAlternative a) {
        if (a.getCalories() == null && a.getProteinGrams() == null && a.getCarbsGrams() == null && a.getFatGrams() == null) {
            return null;
        }
        return fmtNum(a.getCalories()) + " kcal · P " + fmtNum(a.getProteinGrams()) + " · HC " + fmtNum(a.getCarbsGrams())
                + " · G " + fmtNum(a.getFatGrams());
    }

    private void addFooter(Document doc) throws Exception {
        Font footFont = FontFactory.getFont(FontFactory.HELVETICA, 8, GRAY);
        Paragraph source = new Paragraph("Contiene información de Open Food Facts (ODbL). Valores orientativos.", footFont);
        source.setAlignment(Element.ALIGN_CENTER);
        source.setSpacingBefore(24);
        doc.add(source);
        Paragraph footer = new Paragraph("Generado por AdriFitt · adrifitt.app", footFont);
        footer.setAlignment(Element.ALIGN_CENTER);
        footer.setSpacingBefore(4);
        doc.add(footer);
    }

    private void addCell(PdfPTable table, Phrase phrase, Color bg) {
        PdfPCell cell = new PdfPCell(phrase);
        cell.setBackgroundColor(bg);
        cell.setPadding(5);
        cell.setBorder(Rectangle.NO_BORDER);
        table.addCell(cell);
    }

    private void addCell(PdfPTable table, String text, Font font, Color bg) {
        PdfPCell cell = new PdfPCell(new Phrase(text != null ? text : "—", font));
        cell.setBackgroundColor(bg);
        cell.setPadding(5);
        cell.setBorder(Rectangle.NO_BORDER);
        table.addCell(cell);
    }

    private String fmtNum(BigDecimal val) {
        return val != null ? val.stripTrailingZeros().toPlainString() : "—";
    }

    private String fmtQty(BigDecimal qty, String unit) {
        if (qty == null) return unit != null ? unit : "—";
        String q = qty.stripTrailingZeros().toPlainString();
        return unit != null ? q + " " + unit : q;
    }
}
