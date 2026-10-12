package com.adrifit.backend.recipe;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.support.AbstractIntegrationTest;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

/** Recipe book of the trainer and the recipes suggested for each meal of a diet ("Mi dieta"). */
class RecipeIT extends AbstractIntegrationTest {

    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @Test
    void recipe_totalsAndServings_handWrittenIngredientsGetCatalogMacros() {
        Map<String, Object> body = recipeBody("Tortitas de avena", 2,
                List.of(ingredient("Claras de huevo", 200, "g", 104, 22, 1.4, 0.4),
                        ingredient("Pechuga de pollo", 100, "g", null, null, null, null),
                        ingredient("Ingrediente secreto", 10, "g", null, null, null, null)));
        ResponseEntity<Map<String, Object>> created = post("/api/trainer/recipes", body, trainer);

        assertThat(created.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        Map<String, Object> recipe = map(created.getBody().get("recipe"));
        assertThat(recipe).containsEntry("name", "Tortitas de avena").containsEntry("servings", 2);
        assertThat(recipe.get("steps")).isEqualTo(List.of("Bate las claras.", "Haz las tortitas en la sartén."));
        // "Pechuga de pollo" from the catalog: 104 kcal / 100 g.
        assertThat(((Number) map(recipe.get("total")).get("calories")).doubleValue()).isEqualTo(208.0);
        assertThat(((Number) map(recipe.get("perServing")).get("calories")).doubleValue()).isEqualTo(104.0);
        assertThat(created.getBody().get("missingMacros")).isEqualTo(List.of("Ingrediente secreto (no está en la base de alimentos)"));

        Long id = ((Number) recipe.get("id")).longValue();
        List<Map<String, Object>> library = getList("/api/trainer/recipes", trainer).getBody();
        assertThat(library).hasSize(1);
        assertThat(library.get(0)).containsEntry("ingredientCount", 3).containsEntry("dietCount", 0);

        body.put("name", "Tortitas");
        body.put("servings", 1);
        ResponseEntity<Map<String, Object>> updated = put("/api/trainer/recipes/" + id, body, trainer);
        assertThat(updated.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(((Number) map(map(updated.getBody().get("recipe")).get("perServing")).get("calories")).doubleValue()).isEqualTo(208.0);
    }

    @Test
    void dietMeal_suggestsRecipes_clientSeesThemAndTheirPhoto() {
        Long tortitas = recipe("Tortitas de avena");
        Long bowl = recipe("Bowl de yogur");
        Long diet = diet(List.of(tortitas, bowl));

        Map<String, Object> detail = get("/api/trainer/diets/" + diet, trainer).getBody();
        Map<String, Object> breakfast = firstMeal(detail);
        assertThat(recipeNames(breakfast)).containsExactly("Tortitas de avena", "Bowl de yogur");
        // Options: the meal totals only count its foods.
        assertThat(((Number) breakfast.get("totalCalories")).doubleValue()).isEqualTo(300.0);
        assertThat(getList("/api/trainer/recipes", trainer).getBody())
                .allSatisfy(r -> assertThat(r).containsEntry("dietCount", 1));

        Long laura = createClient(trainer, "laura", "laura@mail.com", "secret123");
        assertThat(post("/api/clients/" + laura + "/diets/assign", Map.of("dietId", diet), trainer).getStatusCode())
                .isEqualTo(HttpStatus.OK);
        Long carlos = createClient(trainer, "carlos", "carlos@mail.com", "secret123");
        String lauraToken = login("laura", "secret123");
        String carlosToken = login("carlos", "secret123");

        Map<String, Object> mine = get("/api/client/diet", lauraToken).getBody();
        assertThat(recipeNames(firstMeal(map(mine.get("diet"))))).containsExactly("Tortitas de avena", "Bowl de yogur");

        ResponseEntity<Map<String, Object>> withPhoto = uploadPhoto(tortitas);
        assertThat(withPhoto.getStatusCode()).isEqualTo(HttpStatus.OK);
        String photoUrl = (String) withPhoto.getBody().get("photoUrl");
        assertThat(photoUrl).startsWith("/api/recipes/" + tortitas + "/photo?v=");

        assertThat(rest.exchange(photoUrl, HttpMethod.GET, auth(lauraToken), byte[].class).getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(rest.exchange(photoUrl, HttpMethod.GET, auth(trainer), byte[].class).getStatusCode()).isEqualTo(HttpStatus.OK);
        // Carlos has no diet with that recipe.
        assertThat(rest.exchange(photoUrl, HttpMethod.GET, auth(carlosToken), byte[].class).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(carlos).isNotNull();
        // The client never reaches the recipe book.
        assertThat(get("/api/trainer/recipes/" + tortitas, lauraToken).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void duplicatingTheDiet_keepsTheRecipes_deletingTheRecipe_removesItFromTheMeals() {
        Long tortitas = recipe("Tortitas de avena");
        Long bowl = recipe("Bowl de yogur");
        Long diet = diet(List.of(tortitas, bowl));

        Long copy = id(post("/api/trainer/diets/" + diet + "/duplicate", Map.of(), trainer));
        assertThat(recipeNames(firstMeal(get("/api/trainer/diets/" + copy, trainer).getBody())))
                .containsExactly("Tortitas de avena", "Bowl de yogur");

        assertThat(delete("/api/trainer/recipes/" + tortitas, trainer).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(recipeNames(firstMeal(get("/api/trainer/diets/" + diet, trainer).getBody()))).containsExactly("Bowl de yogur");
        assertThat(recipeNames(firstMeal(get("/api/trainer/diets/" + copy, trainer).getBody()))).containsExactly("Bowl de yogur");
    }

    @Test
    void testSpace_recipesOfTheOtherSpace_areNotFound() {
        Long real = recipe("Tortitas de avena");
        String test = testTrainer();

        assertThat(getList("/api/trainer/recipes", test).getBody()).isEmpty();
        assertThat(get("/api/trainer/recipes/" + real, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        // Nor can a diet of the test space suggest it.
        Map<String, Object> dietBody = dietBody(List.of(real));
        assertThat(post("/api/trainer/diets", dietBody, test).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
    }

    // ── helpers ────────────────────────────────────────────────────────────

    private Long recipe(String name) {
        Map<String, Object> body = recipeBody(name, 1, List.of(ingredient("Avena", 60, "g", 220, 8, 36, 4)));
        ResponseEntity<Map<String, Object>> created = post("/api/trainer/recipes", body, trainer);
        assertThat(created.getStatusCode()).as(String.valueOf(created.getBody())).isEqualTo(HttpStatus.CREATED);
        return ((Number) map(created.getBody().get("recipe")).get("id")).longValue();
    }

    private Long diet(List<Long> recipeIds) {
        ResponseEntity<Map<String, Object>> created = post("/api/trainer/diets", dietBody(recipeIds), trainer);
        assertThat(created.getStatusCode()).as(String.valueOf(created.getBody())).isEqualTo(HttpStatus.CREATED);
        return id(created);
    }

    private static Map<String, Object> dietBody(List<Long> recipeIds) {
        Map<String, Object> food = new HashMap<>();
        food.put("foodName", "Avena");
        food.put("quantity", 80);
        food.put("unit", "g");
        food.put("calories", 300);
        Map<String, Object> meal = new HashMap<>();
        meal.put("name", "Desayuno");
        meal.put("foods", List.of(food));
        meal.put("recipeIds", recipeIds);
        return Map.of("name", "Definición", "days", List.of(Map.of("name", "Día 1", "meals", List.of(meal))));
    }

    private static Map<String, Object> recipeBody(String name, int servings, List<Map<String, Object>> ingredients) {
        Map<String, Object> body = new HashMap<>();
        body.put("name", name);
        body.put("category", "Desayuno");
        body.put("servings", servings);
        body.put("prepMinutes", 15);
        body.put("steps", List.of(" Bate las claras. ", "", "Haz las tortitas\nen la sartén."));
        body.put("ingredients", ingredients);
        return body;
    }

    private static Map<String, Object> ingredient(String name, double qty, String unit, Number kcal, Number p, Number c, Number f) {
        Map<String, Object> i = new HashMap<>();
        i.put("foodName", name);
        i.put("quantity", qty);
        i.put("unit", unit);
        i.put("calories", kcal);
        i.put("proteinGrams", p);
        i.put("carbsGrams", c);
        i.put("fatGrams", f);
        return i;
    }

    private ResponseEntity<Map<String, Object>> uploadPhoto(Long recipeId) {
        MultiValueMap<String, Object> body = new LinkedMultiValueMap<>();
        HttpHeaders part = new HttpHeaders();
        part.setContentType(MediaType.IMAGE_PNG);
        body.add("file", new HttpEntity<>(new ByteArrayResource(png()) {
            @Override
            public String getFilename() {
                return "tortitas.png";
            }
        }, part));
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(trainer);
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.exchange("/api/trainer/recipes/" + recipeId + "/photo", HttpMethod.POST, new HttpEntity<>(body, headers), MAP);
    }

    private String testTrainer() {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", "trainer-pruebas") == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    "trainer-pruebas", "pruebas@adrifit.com", passwordEncoder.encode("pruebas-123"));
        }
        return login("trainer-pruebas", "pruebas-123");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Object o) {
        return (Map<String, Object>) o;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> firstMeal(Map<String, Object> diet) {
        Map<String, Object> day = ((List<Map<String, Object>>) diet.get("days")).get(0);
        return ((List<Map<String, Object>>) day.get("meals")).get(0);
    }

    @SuppressWarnings("unchecked")
    private static List<String> recipeNames(Map<String, Object> meal) {
        return ((List<Map<String, Object>>) meal.get("recipes")).stream().map(r -> (String) r.get("name")).toList();
    }
}
