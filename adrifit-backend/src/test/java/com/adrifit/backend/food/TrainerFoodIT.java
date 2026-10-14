package com.adrifit.backend.food;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/**
 * Library › Alimentos: the trainer's own foods (not in Open Food Facts), their place in the diet editor's
 * search and supermarket filter, the automatic macros of a diet, and the real / test space.
 */
@SuppressWarnings("unchecked")
class TrainerFoodIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas";
    private static final String TEST_PASSWORD = "pruebas-123";

    @Test
    void crud_ofTheTrainersFoods() {
        String trainer = trainerToken();
        var created = post("/api/trainer/foods", empanada(), trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(created.getBody()).containsEntry("name", "Empanada gallega de atún").containsEntry("brand", "Gadis")
                .containsEntry("supermarket", "Gadis").containsEntry("quantity", "450 g");
        assertThat(num(created.getBody(), "kcal")).isEqualTo(260.0);
        assertThat(num(created.getBody(), "unitGrams")).isEqualTo(150.0);
        Long id = id(created);
        post("/api/trainer/foods", food("Bica de Trives", null, null, 380, 6, 52, 16), trainer);

        List<Map<String, Object>> list = getList("/api/trainer/foods", trainer).getBody();
        assertThat(list).extracting(m -> m.get("name")).containsExactly("Bica de Trives", "Empanada gallega de atún");

        Map<String, Object> changed = empanada();
        changed.put("kcal", 250);
        changed.put("supermarket", "Gadis, Froiz");
        changed.put("brand", " ");
        var updated = put("/api/trainer/foods/" + id, changed, trainer);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(num(updated.getBody(), "kcal")).isEqualTo(250.0);
        assertThat(updated.getBody()).containsEntry("brand", null).containsEntry("supermarket", "Gadis, Froiz");
        assertThat(jdbc.queryForObject("SELECT supermarket_keys FROM trainer_foods WHERE id = ?", String.class, id))
                .isEqualTo("|gadis|froiz|");

        assertThat(delete("/api/trainer/foods/" + id, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(getList("/api/trainer/foods", trainer).getBody()).extracting(m -> m.get("name")).containsExactly("Bica de Trives");
        assertThat(delete("/api/trainer/foods/" + id, trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void validation() {
        String trainer = trainerToken();
        var noName = post("/api/trainer/foods", food(" ", null, null, 100, 1, 1, 1), trainer);
        assertThat(noName.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        Map<String, Object> noKcal = food("Queso de tetilla", null, null, 0, 20, 1, 25);
        noKcal.remove("kcal");
        assertThat(post("/api/trainer/foods", noKcal, trainer).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(post("/api/trainer/foods", food("Imposible", null, null, 1000, 1, 1, 1), trainer).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(post("/api/trainer/foods", food("Negativo", null, null, 100, -1, 1, 1), trainer).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        var tooMuch = post("/api/trainer/foods", food("Demasiado", null, null, 500, 60, 30, 20), trainer);
        assertThat(tooMuch.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat((String) tooMuch.getBody().get("message")).contains("más de 100 g");
        assertThat(count("SELECT COUNT(*) FROM trainer_foods")).isZero();
    }

    @Test
    void onlyTheTrainer() {
        createClient(trainerToken(), "ana", "ana@mail.com", "ana12345");
        String client = login("ana", "ana12345");
        assertThat(get("/api/trainer/foods", client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(post("/api/trainer/foods", empanada(), client).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(get("/api/trainer/foods", null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void search_showsTheTrainersFoodsFirst_markedAsHis() {
        String trainer = trainerToken();
        post("/api/trainer/foods", food("Pechuga de pollo campera", "Coren", "Gadis", 110, 23, 0, 2), trainer);

        List<Map<String, Object>> found = getList("/api/foods/search?q=pechuga pollo", trainer).getBody();
        assertThat(found.get(0)).containsEntry("name", "Pechuga de pollo campera").containsEntry("custom", true)
                .containsEntry("brand", "Coren").containsEntry("supermarket", "Gadis");
        // Then the Open Food Facts products, as before.
        assertThat(found.subList(1, found.size())).allSatisfy(f -> assertThat(f).containsEntry("custom", false));
        assertThat(found).hasSize(5);
        // Accents, brand and supermarket also searched; the limit counts both.
        assertThat(names(getList("/api/foods/search?q=coren", trainer).getBody())).containsExactly("Pechuga de pollo campera");
        assertThat(getList("/api/foods/search?q=pechuga&limit=1", trainer).getBody())
                .extracting(f -> f.get("name")).containsExactly("Pechuga de pollo campera");
        // A chain only the trainer's foods have: in the filter list and as a filter.
        assertThat(names(getList("/api/foods/search?q=pechuga&supermarket=gadis", trainer).getBody()))
                .containsExactly("Pechuga de pollo campera");
        assertThat(getList("/api/foods/search?q=pechuga&supermarket=Mercadona", trainer).getBody())
                .extracting(f -> f.get("custom")).containsOnly(false);
        List<Map<String, Object>> chains = getList("/api/foods/supermarkets", trainer).getBody();
        assertThat(chains).extracting(m -> m.get("name"))
                .containsExactly("Alcampo", "Carrefour", "Consum", "Dia", "El Corte Inglés", "Eroski", "Gadis", "Lidl", "Mercadona");
    }

    @Test
    void macros_useTheTrainersFoodByName_withItsUnitWeight() {
        String trainer = trainerToken();
        post("/api/trainer/foods", empanada(), trainer);
        post("/api/trainer/foods", food("Pechuga de pollo", "Coren", "Gadis", 110, 23, 0, 2), trainer);

        var res = post("/api/foods/macros", Map.of("items", List.of(
                item("Empanada gallega de atún", 2, "ud"),     // 2 x 150 g x 2.6
                item("empanada gallega de atun (media)", 100, "g"),
                item("Pechuga de pollo", 150, "g"),            // his own, not the median of the catalog
                item("Copos de avena", 70, "g"))), trainer);
        List<Map<String, Object>> r = (List<Map<String, Object>>) res.getBody().get("items");
        assertThat(num(r.get(0), "calories")).isEqualTo(780.0);
        assertThat(((Map<String, Object>) r.get(0).get("food"))).containsEntry("custom", true);
        assertThat(num(r.get(0), "unitGrams")).isEqualTo(150.0);
        assertThat(num(r.get(1), "calories")).isEqualTo(260.0);
        assertThat(num(r.get(2), "calories")).isEqualTo(165.0);
        assertThat(((Map<String, Object>) r.get(2).get("food"))).containsEntry("brand", "Coren");
        assertThat(num(r.get(3), "carbs")).isEqualTo(41.1);
        // Catalog products counted by units carry their usual weight, so "1 ud" works after picking one.
        List<Map<String, Object>> eggs = getList("/api/foods/search?q=huevos frescos", trainer).getBody();
        assertThat(eggs).isNotEmpty().allSatisfy(f -> assertThat(num(f, "unitGrams")).isEqualTo(55.0));
        assertThat(getList("/api/foods/search?q=avena", trainer).getBody()).allSatisfy(f -> assertThat(f.get("unitGrams")).isNull());
    }

    @Test
    void inventory_listsHisFoodsFirst_thenTheWholeCatalog_pageByPage() {
        String trainer = trainerToken();
        post("/api/trainer/foods", empanada(), trainer);
        post("/api/trainer/foods", food("Pechuga de pollo campera", "Coren", "Gadis", 110, 23, 0, 2), trainer);

        Map<String, Object> first = get("/api/trainer/foods/inventory?size=5", trainer).getBody();
        assertThat(num(first, "total")).isEqualTo(23.0);   // 2 own + the 21 of the test catalog
        assertThat(num(first, "mine")).isEqualTo(2.0);
        List<Map<String, Object>> items = (List<Map<String, Object>>) first.get("items");
        assertThat(items).hasSize(5);
        assertThat(names(items.subList(0, 2))).containsExactly("Empanada gallega de atún", "Pechuga de pollo campera");
        assertThat(items.subList(0, 2)).allSatisfy(f -> assertThat(f).containsEntry("custom", true));
        assertThat(items.subList(2, 5)).allSatisfy(f -> assertThat(f).containsEntry("custom", false));

        // Last page: the catalog continues where the first page left it.
        List<Map<String, Object>> last = (List<Map<String, Object>>) get("/api/trainer/foods/inventory?size=5&page=4", trainer)
                .getBody().get("items");
        assertThat(last).hasSize(3).allSatisfy(f -> assertThat(f).containsEntry("custom", false));

        Map<String, Object> mine = get("/api/trainer/foods/inventory?source=mine", trainer).getBody();
        assertThat(num(mine, "total")).isEqualTo(2.0);
        Map<String, Object> off = get("/api/trainer/foods/inventory?source=off&size=100", trainer).getBody();
        assertThat(num(off, "total")).isEqualTo(21.0);
        assertThat((List<Map<String, Object>>) off.get("items")).hasSize(21).allSatisfy(f -> assertThat(f).containsEntry("custom", false));

        // Text and chain, like the diet editor's search.
        Map<String, Object> pechuga = get("/api/trainer/foods/inventory?q=pechuga pollo", trainer).getBody();
        assertThat(num(pechuga, "total")).isEqualTo(5.0);
        assertThat(((List<Map<String, Object>>) pechuga.get("items")).get(0)).containsEntry("name", "Pechuga de pollo campera");
        assertThat(names((List<Map<String, Object>>) get("/api/trainer/foods/inventory?supermarket=gadis", trainer)
                .getBody().get("items"))).containsExactly("Empanada gallega de atún", "Pechuga de pollo campera");

        // The test space sees the catalog but not the real trainer's foods.
        Map<String, Object> test = get("/api/trainer/foods/inventory?size=1", testTrainer()).getBody();
        assertThat(num(test, "total")).isEqualTo(21.0);
        assertThat(num(test, "mine")).isZero();

        createClient(trainer, "ana", "ana@mail.com", "ana12345");
        assertThat(get("/api/trainer/foods/inventory", login("ana", "ana12345")).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void correction_ofAnOpenFoodFactsProduct_replacesItInHisSpace_untilDeleted() {
        String trainer = trainerToken();
        Map<String, Object> original = ((List<Map<String, Object>>) get("/api/trainer/foods/inventory?source=off&q=avena&size=1", trainer)
                .getBody().get("items")).get(0);
        Long offId = ((Number) original.get("id")).longValue();
        Long before = count("SELECT COUNT(*) FROM food_products WHERE id = ? AND kcal = 999", offId);

        Map<String, Object> fixed = food("Copos de avena corregidos", "Hacendado", "Mercadona", 370, 13, 59, 7);
        fixed.put("replacesFoodId", offId);
        var created = post("/api/trainer/foods", fixed, trainer);
        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(num(created.getBody(), "replacesFoodId")).isEqualTo(offId.doubleValue());
        Long fixId = id(created);

        // His version takes the original's place: in the inventory and in the diet editor's search.
        Map<String, Object> inv = get("/api/trainer/foods/inventory?size=100", trainer).getBody();
        assertThat(num(inv, "total")).isEqualTo(21.0);   // 1 own (the correction) + the 20 other products
        List<Map<String, Object>> items = (List<Map<String, Object>>) inv.get("items");
        assertThat(items.get(0)).containsEntry("name", "Copos de avena corregidos").containsEntry("custom", true);
        assertThat(num(items.get(0), "replacesFoodId")).isEqualTo(offId.doubleValue());
        assertThat(items).extracting(f -> ((Number) f.get("id")).longValue() + ":" + f.get("custom")).doesNotContain(offId + ":false");
        List<Map<String, Object>> found = getList("/api/foods/search?q=avena", trainer).getBody();
        assertThat(found.get(0)).containsEntry("name", "Copos de avena corregidos");
        assertThat(found).noneSatisfy(f -> assertThat(f).containsEntry("custom", false).containsEntry("id", offId.intValue()));
        // The catalog itself is untouched.
        assertThat(count("SELECT COUNT(*) FROM food_products WHERE id = ? AND kcal = 999", offId)).isEqualTo(before);

        // Correcting it again changes the same correction.
        fixed.put("kcal", 372);
        assertThat(id(post("/api/trainer/foods", fixed, trainer))).isEqualTo(fixId);
        assertThat(count("SELECT COUNT(*) FROM trainer_foods WHERE replaces_food_id = ?", offId)).isEqualTo(1);

        // The test space still sees the original.
        assertThat(num(get("/api/trainer/foods/inventory?source=off", testTrainer()).getBody(), "total")).isEqualTo(21.0);

        // A product that does not exist.
        fixed.put("replacesFoodId", 987654321L);
        assertThat(post("/api/trainer/foods", fixed, trainer).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);

        // Deleting the correction brings the original back.
        assertThat(delete("/api/trainer/foods/" + fixId, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(num(get("/api/trainer/foods/inventory?source=off", trainer).getBody(), "total")).isEqualTo(21.0);
    }

    @Test
    void testSpace_hasItsOwnFoods() {
        String real = trainerToken();
        Long realId = id(post("/api/trainer/foods", empanada(), real));
        String test = testTrainer();
        post("/api/trainer/foods", food("Empanada de prueba", null, "Froiz", 200, 5, 20, 10), test);

        assertThat(names(getList("/api/trainer/foods", test).getBody())).containsExactly("Empanada de prueba");
        assertThat(names(getList("/api/trainer/foods", real).getBody())).containsExactly("Empanada gallega de atún");
        assertThat(names(getList("/api/foods/search?q=empanada", test).getBody())).containsExactly("Empanada de prueba");
        assertThat(names(getList("/api/foods/search?q=empanada", real).getBody())).containsExactly("Empanada gallega de atún");
        assertThat(getList("/api/foods/supermarkets", real).getBody()).extracting(m -> m.get("name")).doesNotContain("Froiz");
        assertThat(put("/api/trainer/foods/" + realId, empanada(), test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(delete("/api/trainer/foods/" + realId, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(count("SELECT COUNT(*) FROM trainer_foods WHERE id = ?", realId)).isEqualTo(1);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    private static Map<String, Object> empanada() {
        Map<String, Object> f = food("Empanada gallega de atún", "Gadis", "Gadis", 260, 9, 30, 11);
        f.put("quantity", "450 g");
        f.put("unitGrams", 150);
        return f;
    }

    private static Map<String, Object> food(String name, String brand, String supermarket, double kcal, double protein,
                                            double carbs, double fat) {
        Map<String, Object> f = new HashMap<>();
        f.put("name", name);
        f.put("brand", brand);
        f.put("supermarket", supermarket);
        f.put("kcal", kcal);
        f.put("protein", protein);
        f.put("carbs", carbs);
        f.put("fat", fat);
        return f;
    }

    private static Map<String, Object> item(String name, Number quantity, String unit) {
        Map<String, Object> m = new HashMap<>();
        m.put("foodName", name);
        m.put("quantity", quantity);
        m.put("unit", unit);
        return m;
    }

    private static List<String> names(List<Map<String, Object>> foods) {
        return foods.stream().map(f -> (String) f.get("name")).toList();
    }

    private static double num(Map<String, Object> m, String key) {
        return ((Number) m.get(key)).doubleValue();
    }

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        return login(TEST_TRAINER, TEST_PASSWORD);
    }
}
