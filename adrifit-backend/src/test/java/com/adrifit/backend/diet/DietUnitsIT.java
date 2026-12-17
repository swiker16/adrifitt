package com.adrifit.backend.diet;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Diet foods in units ("2 ud" of a 125 g yogurt): weight per unit stored, kcal and macros calculated, shown in grams. */
class DietUnitsIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void unitsWithTheirWeight_areCalculatedKeptAndPrinted() throws IOException {
        Map<String, Object> salmon = food("Salmón fresco", 2, "ud", 125);
        salmon.put("alternatives", List.of(alt("Pechuga de pollo", 1, "pieza", 200), alt("Jamón serrano", 3, "lonchas", 15)));
        Long dietId = id(post("/api/trainer/diets", diet(
                salmon,
                food("Huevo talla L", 2, "ud", null),       // usual weight of an egg (58 g)
                food("Copos de avena", 50, "g", 999)),       // grams: the weight per unit is not kept
                trainer));

        Map<String, Object> saved = get("/api/trainer/diets/" + dietId, trainer).getBody();
        List<Map<String, Object>> foods = foodsOf(saved);
        assertThat(num(foods.get(0), "unitGrams")).isEqualTo(125.0);
        assertThat(foods.get(2).get("unitGrams")).isNull();
        List<Map<String, Object>> alts = altsOf(foods.get(0));
        assertThat(num(alts.get(0), "unitGrams")).isEqualTo(200.0);
        // "lonchas" is not a counted unit the app knows: its weight is not used (nor kept).
        assertThat(alts.get(1).get("unitGrams")).isNull();

        var res = post("/api/trainer/diets/" + dietId + "/macros", null, trainer);
        assertThat(res.getStatusCode()).isEqualTo(HttpStatus.OK);
        foods = foodsOf(get("/api/trainer/diets/" + dietId, trainer).getBody());
        // 2 × 125 g of salmon at 216 kcal / 100 g.
        assertThat(num(foods.get(0), "calories")).isEqualTo(540.0);
        assertThat(num(foods.get(0), "proteinGrams")).isEqualTo(46.8);
        // 2 eggs × 58 g at 143 kcal / 100 g; the usual weight is now kept in the row.
        assertThat(num(foods.get(1), "calories")).isEqualTo(166.0);
        assertThat(num(foods.get(1), "unitGrams")).isEqualTo(58.0);
        alts = altsOf(foods.get(0));
        assertThat(num(alts.get(0), "calories")).isEqualTo(208.0); // 1 × 200 g of chicken at 104
        assertThat((List<String>) res.getBody().get("missing")).containsExactly("Jamón serrano (pon la cantidad en gramos)");

        // Duplicating keeps it.
        Long copyId = id(post("/api/trainer/diets/" + dietId + "/duplicate", null, trainer));
        assertThat(num(foodsOf(get("/api/trainer/diets/" + copyId, trainer).getBody()).get(0), "unitGrams")).isEqualTo(125.0);

        // PDF: "2 ud (250 g)".
        ResponseEntity<byte[]> pdf = rest.exchange("/api/trainer/diets/" + dietId + "/pdf", HttpMethod.GET, auth(trainer), byte[].class);
        String text = new PdfTextExtractor(new PdfReader(pdf.getBody())).getTextFromPage(1).replaceAll("[\\s\\u2002]+", " ");
        assertThat(text).contains("2 ud (250 g)").contains("2 ud (116 g)").contains("50 g");
    }

    @Test
    void aUnitWithoutWeight_saysWhatIsMissing_andTheEditorCalculationUsesTheRowWeight() {
        Long dietId = id(post("/api/trainer/diets", diet(food("Salmón fresco", 2, "ud", null)), trainer));
        var res = post("/api/trainer/diets/" + dietId + "/macros", null, trainer);
        assertThat((List<String>) res.getBody().get("missing")).containsExactly("Salmón fresco (indica cuánto pesa 1 ud)");

        // Editor ("Calcular macros" before saving): the row's own weight per unit.
        Map<String, Object> item = new HashMap<>();
        item.put("foodName", "Salmón fresco");
        item.put("quantity", 2);
        item.put("unit", "ud");
        item.put("unitGrams", 125);
        Map<String, Object> calc = post("/api/foods/macros", Map.of("items", List.of(item)), trainer).getBody();
        Map<String, Object> first = ((List<Map<String, Object>>) calc.get("items")).get(0);
        assertThat(first).containsEntry("status", "OK");
        assertThat(num(first, "calories")).isEqualTo(540.0);
    }

    @Test
    void theWeightPerUnitIsValidated() {
        var bad = post("/api/trainer/diets", diet(food("Salmón fresco", 2, "ud", 0)), trainer);
        assertThat(bad.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(bad.getBody().toString()).contains("El peso por unidad va de 0,1 a 5000 g");
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    private static Map<String, Object> food(String name, Number quantity, String unit, Number unitGrams) {
        Map<String, Object> f = new HashMap<>();
        f.put("foodName", name);
        f.put("quantity", quantity);
        f.put("unit", unit);
        if (unitGrams != null) {
            f.put("unitGrams", unitGrams);
        }
        return f;
    }

    private static Map<String, Object> alt(String name, Number quantity, String unit, Number unitGrams) {
        Map<String, Object> a = new HashMap<>();
        a.put("alternativeName", name);
        a.put("quantity", quantity);
        a.put("unit", unit);
        a.put("unitGrams", unitGrams);
        return a;
    }

    @SafeVarargs
    private static Map<String, Object> diet(Map<String, Object>... foods) {
        for (int i = 0; i < foods.length; i++) {
            foods[i].put("orderIndex", i);
        }
        return Map.of("name", "Dieta en unidades", "days", List.of(Map.of("name", "Día 1", "dayNumber", 1, "orderIndex", 0,
                "meals", List.of(Map.of("name", "Comida", "orderIndex", 0, "foods", List.of(foods))))));
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> foodsOf(Map<String, Object> diet) {
        Map<String, Object> day = ((List<Map<String, Object>>) diet.get("days")).get(0);
        return (List<Map<String, Object>>) ((List<Map<String, Object>>) day.get("meals")).get(0).get("foods");
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> altsOf(Map<String, Object> food) {
        return (List<Map<String, Object>>) food.get("alternatives");
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }
}
