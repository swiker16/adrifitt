package com.adrifit.backend.pdf;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.domain.Diet;
import com.adrifit.backend.diet.domain.DietAlternative;
import com.adrifit.backend.diet.domain.DietDay;
import com.adrifit.backend.diet.domain.DietFood;
import com.adrifit.backend.diet.domain.DietMeal;
import com.adrifit.backend.diet.domain.DietMealRecipe;
import com.adrifit.backend.recipe.domain.Recipe;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.domain.WorkoutExercise;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/** Realistic sample data for the PDF rendering tests. */
final class PdfSamples {

    private PdfSamples() {
    }

    static Client client() {
        return Client.builder().id(7L).firstName("Laura").lastName("Martínez Ruiz").build();
    }

    static ClientDiet clientDiet(Client client, Diet diet) {
        return ClientDiet.builder().id(3L).client(client).diet(diet)
                .assignedAt(Instant.parse("2026-12-01T10:00:00Z"))
                .trainerNotes("Bebe al menos 2,5 L de agua al día. Si un día entrenas por la tarde, mueve la merienda antes del entreno.")
                .build();
    }

    static Diet diet() {
        Diet diet = Diet.builder().id(11L).name("Definición 1.900 kcal")
                .description("Dieta de definición con 4-5 comidas, alta en proteína y con carbohidratos alrededor del entreno.")
                .objective("Perder grasa manteniendo la masa muscular").days(new ArrayList<>()).build();
        DietDay d1 = day(diet, 1, "Día de entreno", 1900, 150, 190, 60, "Los carbohidratos se concentran antes y después de entrenar.");
        d1.getMeals().add(meal(d1, "Desayuno", "08:00", null,
                food("Copos de avena", 60, "g", null, 225, 8, 36, 4, null,
                        alt("Pan integral", 80, "g", null, 196, 8, 33, 3)),
                food("Claras de huevo", 200, "g", null, 104, 22, 1, 0, "A la plancha o en tortilla"),
                food("Plátano", 1, "ud", 120, 107, 1, 27, 0, null,
                        alt("Manzana", 1, "ud", 170, 88, 0, 23, 0), alt("Arándanos", 125, "g", null, 71, 1, 18, 0))));
        d1.getMeals().add(meal(d1, "Media mañana", "11:30", null,
                food("Yogur griego natural 0%", 170, "g", null, 97, 17, 6, 0, null),
                food("Nueces", 15, "g", null, 98, 2, 2, 10, null, alt("Almendras", 15, "g", null, 87, 3, 3, 8))));
        DietMeal comida = meal(d1, "Comida", "14:00", "Puedes cambiar el arroz por patata cocida (x3 la cantidad).",
                food("Pechuga de pollo", 150, "g", null, 165, 35, 0, 2, null,
                        alt("Pavo", 150, "g", null, 156, 33, 0, 2), alt("Merluza", 200, "g", null, 172, 36, 0, 3)),
                food("Arroz basmati (en crudo)", 70, "g", null, 247, 5, 54, 1, null),
                food("Verduras salteadas", 200, "g", null, 60, 3, 9, 1, "Brócoli, calabacín, pimiento"),
                food("Aceite de oliva virgen extra", 10, "g", null, 90, 0, 0, 10, null));
        comida.getRecipes().add(DietMealRecipe.builder().dietMeal(comida)
                .recipe(Recipe.builder().name("Bowl de pollo teriyaki").build()).build());
        comida.getRecipes().add(DietMealRecipe.builder().dietMeal(comida)
                .recipe(Recipe.builder().name("Arroz tres delicias fit").build()).build());
        d1.getMeals().add(comida);
        d1.getMeals().add(meal(d1, "Merienda (pre-entreno)", "18:00", null,
                food("Tortitas de arroz", 4, "ud", 8, 124, 3, 26, 1, null),
                food("Pavo en lonchas", 60, "g", null, 60, 12, 1, 1, null)));
        d1.getMeals().add(meal(d1, "Cena", "21:30", null,
                food("Salmón", 130, "g", null, 270, 26, 0, 18, null, alt("Atún fresco", 150, "g", null, 216, 35, 0, 8)),
                food("Patata cocida", 200, "g", null, 154, 4, 34, 0, null),
                food("Ensalada verde", 150, "g", null, 30, 2, 4, 0, "Lechuga, tomate, pepino")));
        diet.getDays().add(d1);

        DietDay d2 = day(diet, 2, "Día de descanso", 1650, 150, 120, 65, null);
        d2.getMeals().add(meal(d2, "Desayuno", "09:00", null,
                food("Huevos enteros", 2, "ud", 55, 155, 13, 1, 11, null),
                food("Pan integral", 50, "g", null, 123, 5, 21, 2, null),
                food("Aguacate", 50, "g", null, 80, 1, 4, 7, null)));
        d2.getMeals().add(meal(d2, "Comida", "14:00", null,
                food("Ternera magra", 150, "g", null, 200, 32, 0, 8, null),
                food("Quinoa (en crudo)", 50, "g", null, 184, 7, 32, 3, null),
                food("Verduras al horno", 250, "g", null, 75, 3, 12, 1, null)));
        d2.getMeals().add(meal(d2, "Cena", "21:00", null,
                food("Merluza", 200, "g", null, 172, 36, 0, 3, null),
                food("Ensalada verde", 200, "g", null, 40, 2, 6, 0, null),
                food("Aceite de oliva virgen extra", 10, "g", null, 90, 0, 0, 10, null)));
        diet.getDays().add(d2);
        return diet;
    }

    private static DietDay day(Diet diet, int n, String name, int kcal, int p, int c, int f, String notes) {
        return DietDay.builder().diet(diet).dayNumber(n).orderIndex(n - 1).name(name).notes(notes)
                .targetKcal(kcal).targetProteinG(p).targetCarbsG(c).targetFatG(f).meals(new ArrayList<>()).build();
    }

    private static DietMeal meal(DietDay day, String name, String time, String notes, DietFood... foods) {
        DietMeal m = DietMeal.builder().dietDay(day).name(name).time(time).notes(notes)
                .foods(new ArrayList<>()).recipes(new ArrayList<>()).build();
        for (DietFood f : foods) {
            f.setDietMeal(m);
            m.getFoods().add(f);
        }
        return m;
    }

    private static DietFood food(String name, double qty, String unit, Integer unitGrams, double kcal, double p, double c,
                                 double f, String notes, DietAlternative... alts) {
        DietFood food = DietFood.builder().foodName(name).quantity(bd(qty)).unit(unit)
                .unitGrams(unitGrams == null ? null : bd(unitGrams)).calories(bd(kcal)).proteinGrams(bd(p))
                .carbsGrams(bd(c)).fatGrams(bd(f)).notes(notes).alternatives(new ArrayList<>(List.of(alts))).build();
        for (DietAlternative a : alts) a.setDietFood(food);
        return food;
    }

    private static DietAlternative alt(String name, double qty, String unit, Integer unitGrams, double kcal, double p,
                                       double c, double f) {
        return DietAlternative.builder().alternativeName(name).quantity(bd(qty)).unit(unit)
                .unitGrams(unitGrams == null ? null : bd(unitGrams)).calories(bd(kcal)).proteinGrams(bd(p))
                .carbsGrams(bd(c)).fatGrams(bd(f)).build();
    }

    private static BigDecimal bd(double v) {
        return BigDecimal.valueOf(v);
    }

    static Workout workout() {
        Workout w = Workout.builder().id(21L).name("Torso / Pierna · Hipertrofia")
                .objective("Ganar masa muscular con 4 días por semana").daysPerWeek(4).exercises(new ArrayList<>()).build();
        int i = 0;
        w.getExercises().add(ex(w, i++, 1, "Torso A", "Press banca", "Pecho",
                "[{\"type\":\"WARMUP\",\"sets\":2,\"reps\":\"12\",\"rir\":4,\"restSeconds\":60},"
                        + "{\"type\":\"TOP_SET\",\"sets\":1,\"reps\":\"6\",\"rir\":1,\"targetWeightKg\":80,\"restSeconds\":180},"
                        + "{\"type\":\"BACK_OFF\",\"sets\":3,\"reps\":\"8-10\",\"rir\":2,\"restSeconds\":120,\"tempoUp\":1,\"tempoDown\":3}]",
                "Escápulas retraídas y pies firmes en el suelo."));
        w.getExercises().add(ex(w, i++, 1, "Torso A", "Remo con barra", "Espalda",
                "[{\"type\":\"NORMAL\",\"sets\":4,\"reps\":\"8-10\",\"rir\":2,\"restSeconds\":120}]", null));
        w.getExercises().add(ex(w, i++, 1, "Torso A", "Press militar con mancuernas", "Hombro",
                "[{\"type\":\"NORMAL\",\"sets\":3,\"reps\":\"10-12\",\"rir\":2,\"restSeconds\":90},"
                        + "{\"type\":\"REST_PAUSE\",\"sets\":1,\"miniSets\":[8,4,3],\"miniRestSeconds\":15,\"rirFinal\":0}]",
                "Último bloque solo si te encuentras bien."));
        w.getExercises().add(ex(w, i++, 1, "Torso A", "Elevaciones laterales", "Hombro",
                "[{\"type\":\"DROP_SET\",\"sets\":2,\"reps\":\"12\",\"drops\":2,\"dropPercent\":25,\"restSeconds\":60}]", null));
        w.getExercises().add(ex(w, i++, 1, "Torso A", "Curl bíceps + extensión tríceps", "Brazos",
                "[{\"type\":\"SUPERSET\",\"sets\":3,\"reps\":\"12\",\"restSeconds\":75,\"note\":\"Sin descanso entre ambos ejercicios\"}]",
                null));
        w.getExercises().add(ex(w, i++, 2, "Pierna A", "Sentadilla trasera", "Cuádriceps",
                "[{\"type\":\"WARMUP\",\"sets\":3,\"reps\":\"10-5\",\"note\":\"Varias hasta acercarte al peso de trabajo\"},"
                        + "{\"type\":\"NORMAL\",\"sets\":4,\"reps\":\"6-8\",\"rir\":2,\"restSeconds\":180,\"tempoUp\":1,\"tempoDown\":3}]",
                "Profundidad: muslo paralelo al suelo como mínimo."));
        w.getExercises().add(ex(w, i++, 2, "Pierna A", "Peso muerto rumano", "Isquiotibiales",
                "[{\"type\":\"NORMAL\",\"sets\":3,\"reps\":\"8-10\",\"rir\":2,\"restSeconds\":150}]", null));
        w.getExercises().add(ex(w, i++, 2, "Pierna A", "Prensa", "Cuádriceps",
                "[{\"type\":\"MYO_REPS\",\"activationReps\":15,\"miniSetCount\":4,\"miniReps\":5,\"miniRestSeconds\":10}]", null));
        w.getExercises().add(ex(w, i++, 2, "Pierna A", "Plancha abdominal", "Core",
                "[{\"type\":\"ISOMETRIC\",\"sets\":3,\"holdSeconds\":45,\"restSeconds\":45}]", null));
        w.getExercises().add(ex(w, i++, 2, "Pierna A", "Elevación de gemelos", "Gemelos",
                "[{\"type\":\"AMRAP\",\"sets\":2,\"durationSeconds\":60,\"restSeconds\":60}]", "Pausa de 1″ arriba."));
        // A long day (9 exercises): it has to be shrunk to fit its page.
        String[][] legs = {{"Hip thrust", "Glúteo"}, {"Zancadas búlgaras", "Cuádriceps"}, {"Curl femoral tumbado", "Isquiotibiales"},
                {"Extensión de cuádriceps", "Cuádriceps"}, {"Abducción en máquina", "Glúteo"}, {"Peso muerto con mancuernas", "Isquiotibiales"},
                {"Sentadilla goblet", "Cuádriceps"}, {"Gemelo sentado", "Gemelos"}, {"Rueda abdominal", "Core"}};
        for (String[] l : legs) {
            w.getExercises().add(ex(w, i++, 3, "Pierna B (glúteo)", l[0], l[1],
                    "[{\"type\":\"WARMUP\",\"sets\":1,\"reps\":\"15\",\"rir\":4,\"restSeconds\":60},"
                            + "{\"type\":\"NORMAL\",\"sets\":3,\"reps\":\"10-12\",\"rir\":2,\"restSeconds\":90}]",
                    "Controla la bajada en 3 segundos y aprieta arriba."));
        }
        return w;
    }

    private static WorkoutExercise ex(Workout w, int order, int day, String dayName, String name, String muscle,
                                      String blocks, String notes) {
        return WorkoutExercise.builder().workout(w).orderIndex(order).dayNumber(day).dayName(dayName)
                .exerciseName(name).muscleGroup(muscle).blocksJson(blocks).notes(notes).build();
    }
}
