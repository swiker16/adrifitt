package com.adrifit.backend.diet.service;

import static com.adrifit.backend.common.pdf.PdfTheme.*;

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
import com.adrifit.backend.common.pdf.PdfPageFrame;
import com.adrifit.backend.common.pdf.PdfTheme;
import com.adrifit.backend.diet.domain.DietMealRecipe;
import com.lowagie.text.Chunk;
import com.lowagie.text.Document;
import com.lowagie.text.Element;
import com.lowagie.text.Paragraph;
import com.lowagie.text.Phrase;
import com.lowagie.text.pdf.PdfPCell;
import com.lowagie.text.pdf.PdfPTable;
import com.lowagie.text.pdf.PdfWriter;
import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DietPdfService {

    private static final Logger log = LoggerFactory.getLogger(DietPdfService.class);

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
            Document doc = PdfPageFrame.newDocument();
            PdfWriter writer = PdfWriter.getInstance(doc, baos);
            String name = client != null ? (client.getFirstName() + " " + client.getLastName()).trim() : null;
            writer.setPageEvent(new PdfPageFrame(
                    client != null ? "Plan de nutrición personalizado" : "Plan de nutrición",
                    diet.getName(), meta(client, diet, cd), name));
            doc.open();
            PdfPageFrame.afterOpen(doc);

            addIntro(doc, diet, cd);
            addDietBody(doc, writer, diet);
            addFooter(doc);

            doc.close();
            return baos.toByteArray();
        } catch (Exception e) {
            log.error("Error generating diet PDF for clientId={} dietId={}: {}", client != null ? client.getId() : null,
                    diet.getId(), e.getMessage(), e);
            throw new RuntimeException("Error generating diet PDF: " + e.getMessage(), e);
        }
    }

    /** "Para Laura Martínez · Asignada el 01/12/2026 · Generado el 16/12/2026" (or the days, without a client). */
    private String meta(Client client, Diet diet, ClientDiet cd) {
        DateTimeFormatter f = DateTimeFormatter.ofPattern("dd/MM/yyyy");
        String date = LocalDate.now(clock).format(f);
        int days = diet.getDays() == null ? 0 : diet.getDays().size();
        StringBuilder sb = new StringBuilder();
        if (client != null) {
            sb.append("Para ").append(client.getFirstName()).append(" ").append(client.getLastName()).append("   ·   ");
            if (cd != null && cd.getAssignedAt() != null) {
                sb.append("Asignada el ").append(LocalDate.ofInstant(cd.getAssignedAt(), clock.getZone()).format(f))
                        .append("   ·   ");
            }
        }
        sb.append(days).append(days == 1 ? " día" : " días").append("   ·   Generado el ").append(date);
        return sb.toString();
    }

    private void addIntro(Document doc, Diet diet, ClientDiet cd) throws Exception {
        boolean any = false;
        if (diet.getObjective() != null && !diet.getObjective().isBlank()) {
            doc.add(PdfTheme.callout("Objetivo", diet.getObjective(), BRAND_50, BRAND_100, BRAND, BRAND_FG));
            any = true;
        }
        if (cd != null && cd.getTrainerNotes() != null && !cd.getTrainerNotes().isBlank()) {
            doc.add(PdfTheme.callout("Notas de tu entrenador", cd.getTrainerNotes(), INFO_BG, INFO_BORDER, INFO_FG, INFO_FG));
            any = true;
        } else if (cd == null && diet.getDescription() != null && !diet.getDescription().isBlank()) {
            doc.add(PdfTheme.callout("Descripción", diet.getDescription(), INK_50, BORDER, SUBTLE, MUTED));
            any = true;
        }
        if (!any) {
            doc.add(spacer(2));
        }
    }

    private static Paragraph spacer(float height) {
        Paragraph p = new Paragraph(" ", font(REGULAR, 1, TEXT));
        p.setSpacingAfter(height);
        return p;
    }

    private void addDietBody(Document doc, PdfWriter writer, Diet diet) throws Exception {
        if (diet.getDays() == null) return;
        boolean first = true;
        for (int d = 0; d < diet.getDays().size(); d++) {
            DietDay day = diet.getDays().get(d);
            // One page per day (Iker, 2026-12-16): each day on its own page, shrunk if it's long.
            if (!first) doc.newPage();
            boolean last = d == diet.getDays().size() - 1;
            PdfTheme.fitOnPage(doc, writer, !first, last ? 30 : 0, () -> dayTables(day));
            first = false;
        }
    }

    private List<PdfPTable> dayTables(DietDay day) {
        List<PdfPTable> tables = new ArrayList<>();
        int number = day.getDayNumber() != null ? day.getDayNumber() : (day.getOrderIndex() + 1);
        tables.add(PdfTheme.dayHeader(number, day.getName(), null));
        if (day.getNotes() != null && !day.getNotes().isBlank()) {
            tables.add(PdfTheme.block(PdfTheme.para(day.getNotes(), font(ITALIC, 9, MUTED)), s(6)));
        }
        tables.add(dayTotals(day));
        if (day.getMeals() != null) {
            for (DietMeal meal : day.getMeals()) {
                tables.add(mealCard(meal));
            }
        }
        return tables;
    }

    /** Four stat cards: the day's kcal and macros (summed from its foods), with the trainer's target. */
    private PdfPTable dayTotals(DietDay day) {
        // A macro no food of the day has stays empty ("—") rather than a misleading 0.
        BigDecimal[] sum = new BigDecimal[4];
        if (day.getMeals() != null) {
            for (DietMeal m : day.getMeals()) {
                if (m.getFoods() == null) continue;
                for (DietFood f : m.getFoods()) {
                    BigDecimal[] v = {f.getCalories(), f.getProteinGrams(), f.getCarbsGrams(), f.getFatGrams()};
                    for (int i = 0; i < 4; i++) {
                        if (v[i] != null) sum[i] = sum[i] == null ? v[i] : sum[i].add(v[i]);
                    }
                }
            }
        }
        Integer[] target = {day.getTargetKcal(), day.getTargetProteinG(), day.getTargetCarbsG(), day.getTargetFatG()};
        String[] labels = {"Calorías", "Proteína", "Carbohidratos", "Grasas"};
        String[] units = {"kcal", "g", "g", "g"};
        Color[] accents = {BRAND, PdfTheme.VIOLET, PdfTheme.WARNING, PdfTheme.SUCCESS};

        PdfPTable row = new PdfPTable(new float[]{1, 1, 1, 1});
        row.setWidthPercentage(100);
        row.setSpacingAfter(s(12));
        for (int i = 0; i < 4; i++) {
            boolean summed = sum[i] != null;
            String value = summed ? fmtInt(sum[i]) : target[i] != null ? PdfTheme.thousands(target[i]) : "—";
            PdfPTable card = PdfTheme.cardTable(new float[]{1f}, Color.WHITE, BORDER, null);
            PdfPCell c = PdfTheme.cell(s(9));
            c.setPaddingLeft(s(11));
            Paragraph l = new Paragraph();
            l.add(PdfTheme.pill("", font(BOLD, 3, Color.WHITE), accents[i]));
            l.add(new Chunk(" ", font(REGULAR, 7, TEXT)));
            l.add(PdfTheme.label(labels[i], font(SEMIBOLD, 6.5f, MUTED)));
            c.addElement(l);
            Paragraph v = new Paragraph();
            v.add(new Chunk(value, font(HEADING, 17, TEXT)));
            v.add(new Chunk(" " + units[i], font(MEDIUM, 8, MUTED)));
            v.setSpacingBefore(s(1));
            c.addElement(v);
            String sub = summed && target[i] != null ? "Objetivo " + PdfTheme.thousands(target[i]) + " " + units[i]
                    : summed ? "Total del día" : target[i] != null ? "Objetivo" : "Sin datos";
            c.addElement(new Paragraph(sub, font(REGULAR, 7, SUBTLE)));
            card.addCell(c);
            PdfPCell holder = PdfTheme.cell(s(0));
            holder.setPaddingLeft(s(i == 0 ? 0 : 4));
            holder.setPaddingRight(s(i == 3 ? 0 : 4));
            holder.addElement(card);
            row.addCell(holder);
        }
        return row;
    }

    private static final float[] FOOD_COLUMNS = {4.6f, 1.7f, 1f, 1f, 1f, 1f};

    /** One meal as a card: time pill, name and its totals; one row per food, its alternatives under it. */
    private PdfPTable mealCard(DietMeal meal) {
        PdfPTable t = PdfTheme.cardTable(FOOD_COLUMNS, Color.WHITE, BORDER, null);
        t.setSpacingAfter(s(10));
        t.setKeepTogether(true);

        BigDecimal kcal = null, p = null, c = null, g = null;
        if (meal.getFoods() != null) {
            for (DietFood f : meal.getFoods()) {
                kcal = add(kcal, f.getCalories());
                p = add(p, f.getProteinGrams());
                c = add(c, f.getCarbsGrams());
                g = add(g, f.getFatGrams());
            }
        }

        // Header: [08:00] Desayuno ........ 436 kcal · P 31 · HC 64 · G 4
        Phrase head = new Phrase();
        if (meal.getTime() != null && !meal.getTime().isBlank()) {
            head.add(PdfTheme.pill(meal.getTime(), font(BOLD, 8, BRAND_FG), BRAND_100));
            head.add(new Chunk("  ", font(REGULAR, 10, TEXT)));
        }
        head.add(PdfTheme.chunk(meal.getName(), font(HEADING_SEMI, 11.5f, TEXT)));
        PdfPCell hc = PdfTheme.cell(head, 0);
        hc.setColspan(3);
        hc.setPadding(s(11));
        hc.setPaddingBottom(s(meal.getNotes() != null && !meal.getNotes().isBlank() ? 2 : 9));
        t.addCell(hc);
        Phrase tot = new Phrase();
        if (kcal != null) {
            tot.add(new Chunk(fmtInt(kcal) + " kcal", font(BOLD, 9, TEXT)));
        }
        if (p != null || c != null || g != null) {
            tot.add(new Chunk("   P " + fmtInt(p) + "  ·  HC " + fmtInt(c) + "  ·  G " + fmtInt(g), font(REGULAR, 8, MUTED)));
        }
        PdfPCell tc = PdfTheme.cell(tot, 0);
        tc.setColspan(3);
        tc.setPadding(s(11));
        tc.setPaddingBottom(hc.getPaddingBottom());
        tc.setHorizontalAlignment(Element.ALIGN_RIGHT);
        t.addCell(tc);

        if (meal.getNotes() != null && !meal.getNotes().isBlank()) {
            PdfPCell n = PdfTheme.cell(new Phrase(PdfTheme.safe(meal.getNotes()), font(ITALIC, 8.5f, MUTED)), 0);
            n.setColspan(6);
            n.setPaddingLeft(s(11));
            n.setPaddingRight(s(11));
            n.setPaddingBottom(s(9));
            t.addCell(n);
        }

        if (meal.getFoods() != null && !meal.getFoods().isEmpty()) {
            String[] headers = {"Alimento", "Cantidad", "Kcal", "Prot.", "HC", "Grasa"};
            for (int i = 0; i < headers.length; i++) {
                PdfPCell h = PdfTheme.cell(new Phrase(PdfTheme.label(headers[i], font(SEMIBOLD, 6.5f, SUBTLE))), 0);
                h.setBackgroundColor(INK_50);
                h.setPaddingTop(s(5));
                h.setPaddingBottom(s(5));
                h.setPaddingLeft(s(i == 0 ? 11 : 4));
                h.setPaddingRight(s(i == headers.length - 1 ? 11 : 4));
                h.setHorizontalAlignment(i == 0 ? Element.ALIGN_LEFT : Element.ALIGN_RIGHT);
                t.addCell(h);
            }
            int n = meal.getFoods().size();
            for (int i = 0; i < n; i++) {
                addFoodRows(t, meal.getFoods().get(i), i == n - 1 && (meal.getRecipes() == null || meal.getRecipes().isEmpty()));
            }
        }

        if (meal.getRecipes() != null && !meal.getRecipes().isEmpty()) {
            // Only the names: the steps are in the app ("Mi dieta").
            Paragraph r = new Paragraph();
            r.setLeading(0, 1.9f);
            r.add(PdfTheme.label("Recetas sugeridas", font(SEMIBOLD, 6.5f, SUBTLE)));
            r.add(new Chunk("   ", font(REGULAR, 8, TEXT)));
            for (DietMealRecipe mr : meal.getRecipes()) {
                r.add(PdfTheme.pill(mr.getRecipe().getName(), font(MEDIUM, 8, BRAND_FG), BRAND_50));
                r.add(new Chunk("  ", font(REGULAR, 8, TEXT)));
            }
            PdfPCell rc = PdfTheme.cell(s(0));
            rc.setColspan(6);
            rc.setPadding(s(11));
            rc.setPaddingTop(s(6));
            rc.setPaddingBottom(s(9));
            rc.addElement(r);
            t.addCell(rc);
        }
        return t;
    }

    private void addFoodRows(PdfPTable t, DietFood food, boolean lastOfCard) {
        boolean hasAlts = food.getAlternatives() != null && !food.getAlternatives().isEmpty();
        // The client sees neither the brand nor the supermarket: the kcal are the same wherever it is bought.
        Phrase name = new Phrase(s(11.5f));
        name.add(PdfTheme.chunk(food.getFoodName() != null ? food.getFoodName() : "—", font(MEDIUM, 9, TEXT)));
        if (food.getNotes() != null && !food.getNotes().isBlank()) {
            name.add(new Chunk("\n", font(REGULAR, 9, TEXT)));
            name.add(PdfTheme.chunk(food.getNotes(), font(ITALIC, 7.5f, MUTED)));
        }
        addRow(t, name, fmtQty(food.getQuantity(), food.getUnit(), food.getUnitGrams()),
                food.getCalories(), food.getProteinGrams(), food.getCarbsGrams(), food.getFatGrams(),
                false, !hasAlts && !lastOfCard);
        if (hasAlts) {
            int n = food.getAlternatives().size();
            for (int i = 0; i < n; i++) {
                DietAlternative a = food.getAlternatives().get(i);
                Phrase an = new Phrase();
                an.add(new Chunk("o bien  ", font(SEMIBOLD, 7.5f, BRAND_FG)));
                an.add(PdfTheme.chunk(a.getAlternativeName(), font(REGULAR, 8.5f, MUTED)));
                boolean last = i == n - 1;
                addRow(t, an, a.getQuantity() != null ? fmtQty(a.getQuantity(), a.getUnit(), a.getUnitGrams()) : "—",
                        a.getCalories(), a.getProteinGrams(), a.getCarbsGrams(), a.getFatGrams(), true, last && !lastOfCard);
            }
        }
    }

    private void addRow(PdfPTable t, Phrase name, String qty, BigDecimal kcal, BigDecimal p, BigDecimal c, BigDecimal g,
                        boolean alternative, boolean line) {
        Color color = alternative ? MUTED : TEXT;
        float size = alternative ? 8.5f : 9;
        PdfPCell nc = PdfTheme.cell(name, 0);
        nc.setPaddingLeft(s(alternative ? 19 : 11));
        PdfPCell[] cells = {
                nc,
                PdfTheme.cell(new Phrase(qty, font(REGULAR, size, color)), 0),
                PdfTheme.cell(new Phrase(fmtNum(kcal), font(alternative ? REGULAR : SEMIBOLD, size, color)), 0),
                PdfTheme.cell(new Phrase(fmtNum(p), font(REGULAR, size, color)), 0),
                PdfTheme.cell(new Phrase(fmtNum(c), font(REGULAR, size, color)), 0),
                PdfTheme.cell(new Phrase(fmtNum(g), font(REGULAR, size, color)), 0)};
        for (int i = 0; i < cells.length; i++) {
            PdfPCell cell = cells[i];
            cell.setPaddingTop(s(alternative ? 2 : 7));
            cell.setPaddingBottom(s(alternative ? 4 : 6));
            if (i > 0) {
                cell.setHorizontalAlignment(Element.ALIGN_RIGHT);
                cell.setPaddingLeft(s(4));
                cell.setPaddingRight(s(i == cells.length - 1 ? 11 : 4));
            }
            if (line) {
                PdfTheme.lineBelow(cell);
                cell.setPaddingBottom(cell.getPaddingBottom() + s(2));
            }
            t.addCell(cell);
        }
    }

    private void addFooter(Document doc) throws Exception {
        Paragraph source = new Paragraph(
                "Valores orientativos. Contiene información de Open Food Facts (ODbL).", font(REGULAR, 7.5f, SUBTLE));
        source.setAlignment(Element.ALIGN_CENTER);
        source.setSpacingBefore(10);
        doc.add(source);
    }

    private static BigDecimal add(BigDecimal sum, BigDecimal v) {
        return v == null ? sum : sum == null ? v : sum.add(v);
    }

    private static String fmtInt(BigDecimal v) {
        return v == null ? "—" : PdfTheme.thousands(v.setScale(0, RoundingMode.HALF_UP).longValue());
    }

    private String fmtNum(BigDecimal val) {
        return val != null ? plain(val) : "—";
    }

    /** "100 g", "2 ud (250 g)": counted units with their weight when known. */
    static String fmtQty(BigDecimal qty, String unit, BigDecimal unitGrams) {
        if (qty == null) return unit != null ? unit : "—";
        String q = plain(qty);
        String text = unit != null ? q + " " + unit : q;
        if (unitGrams != null && com.adrifit.backend.food.service.FoodMacroService.isCountedUnit(unit)) {
            text += " (" + plain(qty.multiply(unitGrams).setScale(0, java.math.RoundingMode.HALF_UP)) + " g)";
        }
        return text;
    }

    private static String plain(BigDecimal v) {
        BigDecimal s = v.stripTrailingZeros();
        return (s.scale() < 0 ? s.setScale(0) : s).toPlainString().replace('.', ',');
    }
}
